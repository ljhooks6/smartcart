import { candidateOutputResponse } from "@/lib/food-safety-response";
import { foodSafetyResponse } from "@/lib/food-safety-response";
import { requireProductAccess } from "@/lib/product-access";
import { requireAgreements } from "@/lib/legal-agreements";
import { assessDiet } from "@/lib/dietary-safety";
import OpenAI from "openai";
import { pilotAIBudget } from "@/lib/beta-pilot-ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatRecipeIngredients, mergeRecipeDiets } from "@/lib/recipe-ingredients";
import { getRequestMembership } from "@/lib/server-membership";
import { equipmentViolations, ingredientViolations, recipeViolations } from "@/lib/ai-food-constraints";
import { generateValidatedFood } from "@/lib/validated-food-generation";
import { householdRequestCheck,assertHouseholdUnchanged,householdChangedResponse } from "@/lib/household-restrictions-server";
import { effectiveHouseholdDiet } from "@/lib/household-continuity";
import { generationIdentity } from "@/lib/generation-identity";
import { pantryInventoryInput } from "@/lib/generation-request";
import { fitPantryPlan } from "@/lib/pantry-plan-quantities";
import { pantryActionSchema, pantryCookingScopeProblems, pantryCookingStages, pantryRecipeProblems, renderPantryActions } from "@/lib/pantry-cooking-contract";
import { issueInstructionProof, maxRecipeProofSize, recipeCacheDigest, resolveRecipeProof, verifyInstructionProof } from "@/lib/recipe-provenance";

export const maxDuration = 150;

const recipeRequestSchema = z.object({
  mealTitle: z.string().trim().min(1).max(1000),
  verifyHouseholdOnly:z.literal(true).optional(),
  mealNotes: z.string().max(10000).optional(),
  diet: z.string().max(6000).optional(),
  originalDietaryRestrictions: z.string().max(6000).optional(),
  avoidIngredients: z.string().max(2000).optional(),
  availableEquipment: z.array(z.string().max(100)).max(20).optional(),
  servings: z.number().int().positive().optional(),
  ingredients: z.array(z.object({
    name: z.string().trim().min(1).max(1000),
    amount: z.string().trim().max(1000),
  })).min(1).max(200).optional(),
  recipeMode: z.enum(["pantry-and-store", "pantry-only"]).optional(),
  recipeProof: z.string().min(1).max(maxRecipeProofSize).optional(),
  pantryOnly: z.boolean().optional(),
  pantryPlanId: z.string().max(100).optional(),
  generationPlanId: z.string().max(100).optional(),
  pantryInventory: pantryInventoryInput.optional(),
  instructionProof: z.string().max(200).optional(),
  cachedRecipe: z.object({
    title: z.string().max(1000), prep_time_minutes: z.number().int().min(0),
    ingredients: z.array(z.string().max(2000)).min(1).max(200),
    steps: z.array(z.string().max(12000)).min(1).max(100),
  }).optional(),
});

const recipeResponseSchema = z.object({
  title: z.string().min(1),
  prep_time_minutes: z.number().int().positive(),
  ingredients: z.array(z.string().min(1)).min(1),
  steps: z.array(z.string().min(1)).min(3),
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 60000,
});

export async function POST(request: Request) {
  const productResponse = await requireProductAccess(request); if (productResponse) return productResponse;
  const legalResponse = await requireAgreements(request); if (legalResponse) return legalResponse;
  let body: unknown;

  try {
    const raw = await request.text();
    if (raw.length > 220000) return NextResponse.json({ error: "This recipe request is too large." }, { status: 413 });
    body = JSON.parse(raw);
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
  const data = requestResult.data;
  const { mealTitle, mealNotes, servings, ingredients, diet: currentDiet } = data;
  const membership = await getRequestMembership(request);
  if ("status" in membership) return NextResponse.json({ error: membership.error }, { status: membership.status });
  let owner = membership.userId ? `user:${membership.userId}` : "";
  if (data.recipeProof && !owner) {
    const identity = await generationIdentity(request);
    if ("status" in identity) return NextResponse.json({ error: identity.error }, { status: identity.status });
    owner = identity.owner;
  }
  const source = data.recipeProof ? resolveRecipeProof(owner, data.recipeProof, { name: mealTitle, notes: mealNotes, servings, ingredients }) : null;
  if ((data.recipeProof || data.recipeMode || data.pantryOnly !== undefined || data.pantryPlanId || data.generationPlanId) &&
      (!source || data.recipeMode && data.recipeMode !== source.mode ||
       data.pantryOnly !== undefined && data.pantryOnly !== (source.mode === "pantry-only") || data.pantryPlanId || data.generationPlanId)) {
    return NextResponse.json({
      code: "RECIPE_SOURCE_UNVERIFIED",
      error: "This meal could not be matched to its verified source. Your saved content is unchanged. Reopen the original meal, or generate a new plan to recover Cook instructions.",
    }, { status: 409 });
  }
  const avoidIngredients = [...new Set([source?.avoidIngredients, data.avoidIngredients].filter(Boolean))].join(", ");
  for (const value of [currentDiet, data.originalDietaryRestrictions, source?.diet]) {
    if (!value) continue;
    const failure = foodSafetyResponse({diet:value,avoidIngredients},true);
    if (failure) return failure;
  }
  const requestedDiet = mergeRecipeDiets(currentDiet, data.originalDietaryRestrictions, source?.diet);
  const availableEquipment = source ? source.equipment.filter(item => !data.availableEquipment || data.availableEquipment.includes(item)) : data.availableEquipment;
  const household = await householdRequestCheck(membership.userId, {diet:requestedDiet,avoidIngredients});
  if (household.response) return household.response;
  const diet = effectiveHouseholdDiet(requestedDiet, household.snapshot!);
  const pilotBudget = await pilotAIBudget(body); if (pilotBudget) return pilotBudget;
  const safetyResponse = foodSafetyResponse({diet,avoidIngredients},true);if(safetyResponse)return safetyResponse;
  const preferences = { diet, avoidIngredients, availableEquipment };
  if (ingredients && ingredientViolations(ingredients.map(i => i.name), preferences).length) return NextResponse.json({ error: "This saved meal conflicts with your current dietary preferences. Replace the meal or update your preferences first." }, { status: 422 });
  const ingredientLines = ingredients ? formatRecipeIngredients(ingredients) : undefined;
  const pantryOnly = source?.mode === "pantry-only";
  const maximum = source?.maximumMinutes ?? 240;
  if (pantryOnly) {
    const problems = /\bstew\b/i.test(mealTitle)
      ? pantryCookingScopeProblems(ingredients ?? [], servings ?? 0, maximum, availableEquipment ?? [])
      : ["The currently supported method covers a measured stovetop vegetable and cooked-legume stew."];
    if (problems.length) return NextResponse.json({ code: "COOK_METHOD_UNAVAILABLE", error: "Cooking instructions are not available for this Pantry Only meal. " + problems[0] + " The saved meal and amounts stay available." }, { status: 422 });
    const stock = fitPantryPlan([{ingredients: ingredients ?? []}], [], {
      pantryInventory: data.pantryInventory,
      combinedPantryItems: data.pantryInventory?.map(item => item.name).join(", "),
    });
    if (!stock.meals.length) return NextResponse.json({ code: "COOK_STOCK_UNCONFIRMED", error: "Check and measure the listed ingredients in Pantry before opening cooking instructions for this meal." }, { status: 422 });
  }
  const cacheContext = [diet, avoidIngredients, availableEquipment, household.snapshot!.revision];
  if (data.verifyHouseholdOnly) {
    if (source && (!data.cachedRecipe || !data.instructionProof || !verifyInstructionProof(owner, recipeCacheDigest(data.recipeProof!, cacheContext, data.cachedRecipe), data.instructionProof))) {
      return NextResponse.json({ code: "RECIPE_CACHE_UNVERIFIED", error: "These device instructions no longer match the verified meal and current kitchen settings. Reopen to request fresh instructions." }, { status: 409 });
    }
    if (data.cachedRecipe) {
      const failure = candidateOutputResponse({diet,avoidIngredients},data.cachedRecipe);
      if (failure) return failure;
      if (!source && (ingredientViolations([...data.cachedRecipe.ingredients,...data.cachedRecipe.steps], preferences).length ||
          equipmentViolations(data.cachedRecipe.steps.join(" "),availableEquipment).length)) {
        return NextResponse.json({ code: "SAVED_INSTRUCTIONS_REVIEW", error: "These saved instructions conflict with your current kitchen settings. Your saved recipe was kept." }, { status: 422 });
      }
    }
    return NextResponse.json({verified:true},{headers:{"Cache-Control":"private, no-store"}});
  }
  const complete = async (recipe: z.infer<typeof recipeResponseSchema>) => {
    const candidateFailure = candidateOutputResponse({diet,avoidIngredients},recipe);
    if(candidateFailure)return candidateFailure;
    await assertHouseholdUnchanged(membership.userId,{diet,avoidIngredients},household.snapshot!.revision);
    const instructionProof = data.recipeProof ? issueInstructionProof(owner, recipeCacheDigest(data.recipeProof, cacheContext, recipe)) : undefined;
    return NextResponse.json({ dietarySafety: assessDiet([...recipe.ingredients, ...recipe.steps], diet), ...recipe, instructionProof }, {headers:{"Cache-Control":"private, no-store"}});
  };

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
Meal notes: ${mealNotes?.trim() || "None provided"}
Diet: ${diet || "No preference"}
Excluded ingredients: ${avoidIngredients || "None"}
Available equipment: ${availableEquipment?.join(", ") ?? "Oven, Stovetop, Microwave"}
Servings: ${typeof servings === "number" ? servings : "Use a reasonable default"}
Planned ingredients: ${ingredientLines ? JSON.stringify(ingredientLines) : "No stored ingredient list; create a practical recipe."}
`;

  try {
    if (pantryOnly && ingredients && servings && ingredientLines) {
      const parsed = await generateValidatedFood(openai, {
        beforeRequest: () => assertHouseholdUnchanged(membership.userId, {diet,avoidIngredients}, household.snapshot!.revision),
        model: membership.plan === "plus" ? "gpt-6.1-sol" : "gpt-6-luna",
        system: "Return JSON only with prep_time_minutes and actions. Each action must have action (literal code), ingredientIds (exact supplied indices) and minutes (integer in the supplied range). Follow the supplied stage order. Include five minutes to reach a simmer in total elapsed time. Do not add steps, ingredients, substitutions or prose.",
        user: JSON.stringify({ stages: pantryCookingStages(ingredients), maximum }),
        parse: value => pantryActionSchema.parse(value),
        validate: value => pantryRecipeProblems(value, ingredients, maximum, availableEquipment ?? []),
      });
      return await complete({ title: mealTitle, prep_time_minutes: parsed.prep_time_minutes, ingredients: ingredientLines, steps: renderPantryActions(parsed, ingredients, servings) });
    }
    const parsed = await generateValidatedFood(openai, {
      beforeRequest:()=>assertHouseholdUnchanged(membership.userId,{diet,avoidIngredients},household.snapshot!.revision),
      model: membership.plan === "plus" ? "gpt-6.1-sol" : "gpt-6-luna",
      system: systemPrompt.trim(), user: userPrompt.trim(),
      parse: value => recipeResponseSchema.parse(value),
      validate: value => [...recipeViolations(value, ingredients, preferences),
        ...(source?.maximumMinutes && value.prep_time_minutes > source.maximumMinutes ? [`Keep total time within ${source.maximumMinutes} minutes`] : [])],
    });
    // Preserve the stored plan exactly, even if the model rewrites its list.
    return await complete({ ...parsed, ingredients: ingredientLines ?? parsed.ingredients });
  } catch (error) {
    const householdFailure=householdChangedResponse(error);if(householdFailure)return householdFailure;
    return NextResponse.json({ error: "We couldn't create a recipe that meets your preferences. Please try again." }, { status: 502 });
  }
}
