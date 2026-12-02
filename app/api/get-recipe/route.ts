import { candidateOutputResponse } from "@/lib/food-safety-response";
import { foodSafetyResponse } from "@/lib/food-safety-response";
import { requireProductAccess } from "@/lib/product-access";
import { requireAgreements } from "@/lib/legal-agreements";
import { mergeDietaryEntries } from "@/lib/dietary-safety";
import { assessDiet } from "@/lib/dietary-safety";
import OpenAI from "openai";
import { pilotAIBudget } from "@/lib/beta-pilot-ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatRecipeIngredients } from "@/lib/recipe-ingredients";
import { getRequestMembership } from "@/lib/server-membership";
import { ingredientViolations, recipeViolations } from "@/lib/ai-food-constraints";
import { generateValidatedFood } from "@/lib/validated-food-generation";
import {pantryActionSchema,pantryRecipeProblems,renderPantryActions,pantryRecipeStockProblems,pantryCookingScopeProblems,pantryCookingStages} from "@/lib/pantry-recipe-contract";
import {pantryQuantityProblem} from "@/lib/pantry-plan-quantities";
import {resolveRecipeProvenance,RecipeProvenanceError} from "@/lib/recipe-provenance";

export const maxDuration = 150;

const recipeRequestSchema = z.object({
  mealTitle: z.string().trim().min(1),
  mealNotes: z.string().max(10000).optional(),
  diet: z.string().max(6000).optional(),
  originalDietaryRestrictions: z.string().max(6000).optional(),
  avoidIngredients: z.string().max(2000).optional(),
  availableEquipment: z.array(z.string().max(100)).max(20).optional(),
  servings: z.number().int().positive().optional(),
  pantryOnly:z.boolean().optional(),
  generationPlanId:z.string().min(1).max(180).optional(),
  verifyOnly:z.boolean().optional(),
  cachedRecipe:z.unknown().optional(),
  pantryPlanId:z.string().min(1).max(180).optional(),
  maximumMinutes:z.number().int().min(1).max(240).optional(),
  pantryInventory:z.array(z.object({name:z.string().min(1).max(150),quantity:z.number().finite().min(0).max(1000000).optional(),unit:z.string().max(30).optional(),status:z.enum(["owned","stocked","low","restock"])})).max(200).optional(),
  ingredients: z.array(z.object({
    name: z.string().trim().min(1),
    amount: z.string().trim().min(1),
  })).min(1).max(200).optional(),
});

const recipeResponseSchema = z.object({
  title: z.string().min(1),
  prep_time_minutes: z.number().int().positive(),
  ingredients: z.array(z.string().min(1)).min(1),
  steps: z.array(z.string().min(1)).min(3),
});
const cachedRecipeSchema=recipeResponseSchema.extend({pantryActions:pantryActionSchema.optional()});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 60000,
});

export async function POST(request: Request) {
  const productResponse = await requireProductAccess(request); if (productResponse) return productResponse;
  const legalResponse = await requireAgreements(request); if (legalResponse) return legalResponse;
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const requestResult = recipeRequestSchema.safeParse(body);
  if (!requestResult.success) {
    return NextResponse.json(
      { error: "Provide a meal title, valid servings, and ingredient names with amounts when supplied." },
      { status: 400 },
    );
  }
  let { mealTitle, servings, ingredients, diet: currentDiet, avoidIngredients, availableEquipment } = requestResult.data;
  let diet=mergeDietaryEntries(currentDiet || "",requestResult.data.originalDietaryRestrictions);
  const membership = await getRequestMembership(request);
  if ("status" in membership) return NextResponse.json({ error: membership.error }, { status: membership.status });
  const pilotBudget = await pilotAIBudget(body); if (pilotBudget) return pilotBudget;
  const safetyResponse = foodSafetyResponse({diet,avoidIngredients},true);if(safetyResponse)return safetyResponse;
  let proof;
  try{proof=await resolveRecipeProvenance(membership.userId,requestResult.data);}
  catch(error){return error instanceof RecipeProvenanceError?NextResponse.json({code:error.code,error:error.message},{status:error.status}):NextResponse.json({code:"RECIPE_PROVENANCE_UNAVAILABLE",error:"Meal verification is temporarily unavailable. No cooking request was sent."},{status:503});}
  ({mealTitle,servings,ingredients,diet,avoidIngredients,availableEquipment}=proof);
  const originalSafety=foodSafetyResponse({diet,avoidIngredients},true);if(originalSafety)return originalSafety;
  const preferences = { diet, avoidIngredients, availableEquipment };
  if (ingredients && ingredientViolations(ingredients.map(i => i.name), preferences).length) return NextResponse.json({ error: "This saved meal conflicts with your current dietary preferences. Replace the meal or update your preferences first." }, { status: 422 });
  const ingredientLines = ingredients ? formatRecipeIngredients(ingredients) : undefined;
  const cached=cachedRecipeSchema.safeParse(requestResult.data.cachedRecipe);
  const cachedOrdinaryValid=cached.success&&cached.data.prep_time_minutes<=proof.maximumMinutes&&recipeViolations(cached.data,ingredients,preferences).length===0;
  if(proof.pantryOnly){
    const {pantryInventory}=requestResult.data,maximumMinutes=proof.maximumMinutes;
    if(!pantryInventory?.length)return NextResponse.json({error:"Review and confirm the current pantry before opening this verified Pantry Only recipe."},{status:422});
    const inventory={mealSourceMode:"pantry-only",combinedPantryItems:pantryInventory.map(i=>i.name).join(", "),pantryInventory};
    const problem=pantryQuantityProblem(inventory),stock=pantryRecipeStockProblems(ingredients,inventory);
    if(problem||stock.length)return NextResponse.json({error:problem||stock.join(" ")},{status:422});
    const scope=pantryCookingScopeProblems(ingredients,servings,maximumMinutes,availableEquipment);
    if(scope.length)return NextResponse.json({code:"PANTRY_COOK_METHOD_UNSUPPORTED",error:scope.join(" ")},{status:422});
    const cachedActions=cached.success?cached.data.pantryActions:undefined;
    const cachedRecipeValid=!!(cachedOrdinaryValid&&cached.success&&cachedActions&&cached.data.title===mealTitle&&cached.data.prep_time_minutes===cachedActions.prep_time_minutes&&JSON.stringify(cached.data.ingredients)===JSON.stringify(ingredientLines)&&pantryRecipeProblems(cachedActions,ingredients,maximumMinutes,availableEquipment).length===0&&JSON.stringify(cached.data.steps)===JSON.stringify(renderPantryActions(cachedActions,ingredients,servings)));
    if(requestResult.data.verifyOnly)return NextResponse.json({verified:true,recipeBinding:proof.binding,recipeProvenanceVersion:2,pantryOnly:true,cachedRecipeValid});
    try{
      const checked=await generateValidatedFood(openai,{
        model:membership.plan==="plus"?"gpt-6.1-sol":"gpt-6-luna",
        system:'Return JSON only: {"prep_time_minutes":integer,"actions":[{"action":"chop","ingredientIds":[integer],"minutes":integer}]}. The action field must be a literal enum code, never an instruction sentence: "chop", "heat", "saute", "mix", "simmer", or "serve". No additional fields, prices or prose. Copy each action code and ingredientIds exactly from the seven supplied stages, in order: ["chop","heat","saute","saute","mix","simmer","serve"]. Choose positive integer minutes between each stage\'s minMinutes and maxMinutes. Do not include minMinutes/maxMinutes in the output. prep_time_minutes must be at least sum(actions.minutes) + 5 for reaching a simmer, and no more than maximumMinutes. This is a measured vegetable/already-cooked-legume stew, not rice or raw-legume cooking. Each ingredient enters once; repeated references mean the same food, not another allocation. Human-readable heat, texture, reheating and stop guidance is rendered by the server. Never change quantities/forms, omit preparation, compress time or invent extra purchases.',
        user:JSON.stringify({mealTitle,ingredients:ingredients.map((i,id)=>({id,...i})),servings,availableEquipment,maximumMinutes,stages:pantryCookingStages(ingredients)}),
        parse:value=>pantryActionSchema.safeParse(value),
        validate:value=>value.success?pantryRecipeProblems(value.data,ingredients,maximumMinutes,availableEquipment??[]):["Invalid cooking-action schema at "+value.error.issues.slice(0,8).map(i=>i.path.join(".")||"root").join(", ")+". Copy the literal action codes and ingredientIds from stages; action is an enum such as \"chop\", not a cooking sentence. Return only prep_time_minutes and actions with action/ingredientIds/minutes; do not add ingredient prices."],
      });
      if(!checked.success)throw new Error("Unverified cooking-action schema");
      const parsed=checked.data;
      const output={title:mealTitle,prep_time_minutes:parsed.prep_time_minutes,ingredients:ingredientLines!,steps:renderPantryActions(parsed,ingredients,servings),pantryActions:parsed,pantryContractVersion:2,recipeBinding:proof.binding,recipeProvenanceVersion:2,dietarySafety:assessDiet(ingredientLines,diet)};
      if(recipeViolations(output,ingredients,preferences).length)return NextResponse.json({error:"Cooking instructions did not pass the existing food and equipment checks."},{status:422});
      const candidateFailure=candidateOutputResponse({diet,avoidIngredients},output);if(candidateFailure)return candidateFailure;
      return NextResponse.json(output);
    }catch{return NextResponse.json({error:"The Pantry Only cooking actions could not be verified against the measured ingredients, forms, equipment and time. No unverified instructions were returned."},{status:422});}
  }

  if(requestResult.data.verifyOnly)return NextResponse.json({verified:true,recipeBinding:proof.binding,recipeProvenanceVersion:2,pantryOnly:false,cachedRecipeValid:cachedOrdinaryValid});

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY is missing." },
      { status: 500 },
    );
  }

  const systemPrompt = `
You are a precise weeknight recipe writer.
Create a fast, easy, appetizing recipe for a single dinner from a meal plan.

Rules:
- Return valid JSON only.
- Keep the recipe practical for home cooks.
- Include one realistic prep time in minutes.
- Include a concise ingredient list.
- Include clear, step-by-step instructions.
- Obey the diet, ingredient exclusions, and available equipment. Do not offer alternatives needing unavailable appliances.
- For raw chicken or turkey, include an internal thermometer check of 165°F/74°C; color alone is not a doneness check.
- Keep the recipe aligned with the given meal title and notes.
- When planned ingredients are provided, they are the complete source of truth for the recipe. Use their exact names, types, and quantities, including every planned side. Do not add ingredients, substitute varieties, or change quantities. Only water may be used without an ingredient entry. Write steps using this same list.
- Do not suggest optional garnishes or extra amounts beyond the planned list. If garnishing, reserve part of the listed amount and explain that in the steps.
- Use this exact JSON shape:
{
  "title": "string",
  "prep_time_minutes": number,
  "ingredients": ["string"],
  "steps": ["string"]
}
`;

  const userPrompt = `
Meal title: ${mealTitle}
Meal notes: Use only the authoritative ingredient list and constraints below.
Diet: ${diet || "No preference"}
Excluded ingredients: ${avoidIngredients || "None"}
Available equipment: ${availableEquipment?.join(", ") ?? "Oven, Stovetop, Microwave"}
Servings: ${typeof servings === "number" ? servings : "Use a reasonable default"}
Planned ingredients: ${ingredientLines ? JSON.stringify(ingredientLines) : "No stored ingredient list; create a practical recipe."}
`;

  try {
    const parsed = await generateValidatedFood(openai, {
      model: membership.plan === "plus" ? "gpt-6.1-sol" : "gpt-6-luna",
      system: systemPrompt.trim(), user: userPrompt.trim(),
      parse: value => recipeResponseSchema.parse(value),
      validate: value => [...recipeViolations(value, ingredients, preferences),...(value.prep_time_minutes>proof.maximumMinutes?["Keep the original cooking time limit"]:[])],
    });
    const candidateFailure=candidateOutputResponse({diet,avoidIngredients},{...parsed,ingredients:ingredientLines ?? parsed.ingredients});if(candidateFailure)return candidateFailure;
    return NextResponse.json({
      dietarySafety: assessDiet([...parsed.ingredients, ...parsed.steps], diet),
      recipeBinding:proof.binding,recipeProvenanceVersion:2,
      ...parsed,
      // Preserve the stored plan exactly, even if the model rewrites its list.
      ingredients: ingredientLines ?? parsed.ingredients,
    });
  } catch {
    return NextResponse.json({ error: "We couldn't create a recipe that meets your preferences. Please try again." }, { status: 502 });
  }
}
