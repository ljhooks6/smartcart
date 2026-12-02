import {optionalMealPauseResponse} from "@/lib/meal-availability";
import { candidateOutputResponse } from "@/lib/food-safety-response";
import { foodTermMatches, equipmentRequirementText } from "@/lib/meal-quality";
import { foodSafetyResponse } from "@/lib/food-safety-response";
import { requireProductAccess } from "@/lib/product-access";
import { requireAgreements } from "@/lib/legal-agreements";
import { assessDiet, allergyConflicts } from "@/lib/dietary-safety";
import { getRequestMembership } from "@/lib/server-membership";
import OpenAI from "openai";
import { pilotAIBudget } from "@/lib/beta-pilot-ai";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  buildAvoidanceGuidance,
  buildAdventureLevelGuidance,
  buildCuisineGuidance,
  buildMustHaveGuidance,
  mealMatchesCuisinePreference,
  normalizeDietaryPreferences,
  parseMealNameList,
} from "@/lib/meal-request-normalization";
import { buildReplaceMealPrompts } from "@/lib/meal-prompt-builders";
import { buildMealVarietyGuidance, mealTitles } from "@/lib/meal-variety";
import {resolveRecipeProvenance,persistOrdinaryReplacement,RecipeProvenanceError} from "@/lib/recipe-provenance";
import {replacementIngredientItems} from "@/lib/recipe-ingredients";
import {cookingTimeLimitMinutes} from "@/lib/cooking-time";

type ReplaceMealRequest = {
  generationPlanId?:string;pantryPlanId?:string;sourceIngredients?:Array<{name:string;amount:string}>;sourceServings?:number;
  budget: number;
  diet: string;
  householdSize: number;
  combinedPantryItems: string;
  rejectedMealTitle: string;
  mealType?: "breakfast" | "lunch" | "dinner";
  prepTime?: string;
  adventureLevel?: string;
  cuisinePreference?: string;
  mustHaveIngredient?: string;
  avoidIngredients?: string;
  existingMeals?: string;
  currentMealsContext?: string;
  recentRejectedMeals?: string[];
  availableEquipment?: string[];
  mealSourceMode?: "pantry-only" | "pantry-and-store";
};

const replaceMealResponseSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  prepTime: z.number().int().positive(),
  ingredients: z.array(z.string().min(1)).min(1),
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  maxRetries: 0,
  timeout: 30000,
});

const FREE_MEAL_REPLACEMENT_MODEL = "gpt-4.1";
const PLUS_MEAL_REPLACEMENT_MODEL = "gpt-6.1-sol";

const TITLE_STOP_WORDS = new Set([
  "and",
  "with",
  "the",
  "a",
  "an",
  "style",
  "classic",
  "crispy",
  "creamy",
  "spicy",
  "easy",
  "weeknight",
  "loaded",
  "homestyle",
  "fresh",
  "roasted",
  "grilled",
  "baked",
]);

const TITLE_FAMILY_KEYWORDS = [
  "burger",
  "wrap",
  "taco",
  "quesadilla",
  "pasta",
  "spaghetti",
  "meatball",
  "stir-fry",
  "stir fry",
  "skillet",
  "curry",
  "bowl",
  "sheet-pan",
  "sheet pan",
  "salad",
  "sandwich",
  "soup",
  "chili",
] as const;

function buildEquipmentSet(availableEquipment?: string[]) {
  return new Set(
    (Array.isArray(availableEquipment) ? availableEquipment : [])
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function findReplacementEquipmentViolations(
  title: string,
  description: string,
  selectedEquipmentSet: Set<string>,
) {
  const haystack = equipmentRequirementText(`${title} ${description}`);
  const violations: string[] = [];

  if (
    !selectedEquipmentSet.has("Oven") &&
    /\bbaked\b|\broasted\b|\bsheet[- ]pan\b|\bcasserole\b|\bgratin\b|\bbroiled\b/.test(
      haystack,
    )
  ) {
    violations.push("Oven");
  }

  if (
    !selectedEquipmentSet.has("Grill") &&
    /\bgrilled\b|\bon the grill\b|\bchar[- ]grilled\b/.test(haystack)
  ) {
    violations.push("Grill");
  }

  if (
    !selectedEquipmentSet.has("Air Fryer") &&
    /\bair fryer\b|\bair[- ]fried\b/.test(haystack)
  ) {
    violations.push("Air Fryer");
  }

  if (
    !selectedEquipmentSet.has("Slow Cooker") &&
    /\bslow cooker\b|\bcrockpot\b/.test(haystack)
  ) {
    violations.push("Slow Cooker");
  }

  if (
    !selectedEquipmentSet.has("Blender") &&
    /\bblender\b|\bblended\b|\bpur[eé]ed\b/.test(haystack)
  ) {
    violations.push("Blender");
  }

  return Array.from(new Set(violations));
}

function extractMeaningfulTitleTokens(title: string) {
  return Array.from(
    new Set(
      title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 2 && !TITLE_STOP_WORDS.has(token)),
    ),
  );
}

function findTitleFamily(title: string) {
  const lowered = title.toLowerCase();
  return TITLE_FAMILY_KEYWORDS.find((keyword) => lowered.includes(keyword)) ?? null;
}

function isTooSimilarToRejectedMeal(rejectedTitle: string, replacementTitle: string) {
  const rejectedTokens = extractMeaningfulTitleTokens(rejectedTitle);
  const replacementTokens = extractMeaningfulTitleTokens(replacementTitle);
  const sharedTokens = rejectedTokens.filter((token) =>
    replacementTokens.includes(token),
  );
  const rejectedFamily = findTitleFamily(rejectedTitle);
  const replacementFamily = findTitleFamily(replacementTitle);

  if (sharedTokens.length >= 2) {
    return true;
  }

  if (rejectedFamily && replacementFamily && rejectedFamily === replacementFamily) {
    return true;
  }

  return false;
}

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

  const paused=optionalMealPauseResponse(body);if(paused)return paused;

  let {
    budget,
    diet,
    householdSize,
    combinedPantryItems,
    rejectedMealTitle,
    mealSourceMode,
    mealType,
    prepTime,
    adventureLevel,
    cuisinePreference: requestedCuisinePreference,
    mustHaveIngredient,
    avoidIngredients,
    existingMeals,
    currentMealsContext,
    recentRejectedMeals,
    availableEquipment,
  } = (body as Partial<ReplaceMealRequest>) ?? {};

  if (
    typeof budget !== "number" ||
    typeof diet !== "string" ||
    typeof householdSize !== "number" ||
    typeof combinedPantryItems !== "string" ||
    typeof rejectedMealTitle !== "string"
  ) {
    return NextResponse.json(
      {
        error:
          "Missing required fields: budget, diet, householdSize, combinedPantryItems, rejectedMealTitle",
      },
      { status: 400 },
    );
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY is missing." },
      { status: 500 },
    );
  }

  const membership = await getRequestMembership(request);
  if ("status" in membership) return NextResponse.json({ error: membership.error }, { status: membership.status });
  const safetyResponse=foodSafetyResponse({diet,avoidIngredients},true);if(safetyResponse)return safetyResponse;
  if(mealSourceMode==="pantry-only")return NextResponse.json({error:"Pantry Only replacement requires revalidating the complete measured week. Return to Plan to generate a new validated plan; your existing meals are unchanged."},{status:422});
  let proof;
  try{
    const reference=body as ReplaceMealRequest;
    proof=await resolveRecipeProvenance(membership.userId,{...reference,mealTitle:rejectedMealTitle,ingredients:reference.sourceIngredients,servings:reference.sourceServings??householdSize,maximumMinutes:cookingTimeLimitMinutes(prepTime)??undefined});
    if(proof.pantryOnly)return NextResponse.json({code:"PANTRY_REPLACEMENT_RESTRICTED",error:"This is a verified Pantry Only plan. Regenerate the complete measured plan; changing the client mode cannot authorize a replacement."},{status:422});
    if((proof.source.result.recipeReplacements?.length??0)>=40)return NextResponse.json({error:"Start a new plan before further replacements."},{status:409});
    diet=proof.diet;avoidIngredients=proof.avoidIngredients;availableEquipment=proof.availableEquipment;
    const originalSafety=foodSafetyResponse({diet,avoidIngredients},true);if(originalSafety)return originalSafety;
  }catch(error){return NextResponse.json({error:error instanceof RecipeProvenanceError?error.message:"Meal verification is temporarily unavailable."},{status:error instanceof RecipeProvenanceError?error.status:503});}
  const selectedEquipment=availableEquipment.join(", "),selectedEquipmentSet=buildEquipmentSet(availableEquipment);
  const pilotBudget = await pilotAIBudget(body); if (pilotBudget) return pilotBudget;
  const isPremiumReplacement = membership.plan === "plus";
  const cuisinePreference = isPremiumReplacement && typeof requestedCuisinePreference === "string" ? requestedCuisinePreference : "";

  const dietaryPreferences = normalizeDietaryPreferences(diet);
  const mustHaveGuidance = buildMustHaveGuidance(mustHaveIngredient);
  const adventureGuidance = buildAdventureLevelGuidance(adventureLevel);
  const cuisineGuidance = buildCuisineGuidance(cuisinePreference);
  const avoidanceGuidance = buildAvoidanceGuidance(avoidIngredients);
  const rejectedHistory = mealTitles(recentRejectedMeals, 12);
  const blockedTitles = Array.from(
    new Set([
      ...parseMealNameList(existingMeals),
      ...(isPremiumReplacement ? parseMealNameList(currentMealsContext) : []),
      ...(rejectedHistory.map((meal) =>
        meal.trim().toLowerCase(),
      )),
      rejectedMealTitle.trim().toLowerCase(),
    ]),
  ).filter(Boolean);

  const { systemPrompt, userPrompt } = buildReplaceMealPrompts({
    varietyGuidance: buildMealVarietyGuidance({
      existingMeals: currentMealsContext || existingMeals,
      recentRejectedMeals: [rejectedMealTitle, ...rejectedHistory].slice(0, 12),
      mustHaveIngredient, mealSourceMode,
    }),
    adventureGuidance: adventureGuidance.replacementBlock,
    adventureLevel: adventureLevel || "No preference provided",
    avoidancePromptBlock: avoidanceGuidance.promptBlock,
    blockedTitles,
    budget,
    combinedPantryItems,
    cuisinePromptBlock: cuisineGuidance.promptBlock,
    currentMealsContext: (currentMealsContext ?? existingMeals)?.trim() || "None provided",
    dietaryPromptBlock: dietaryPreferences.promptBlock,
    existingMeals: existingMeals?.trim() || "None provided",
    householdSize,
    mustHavePromptBlock: mustHaveGuidance.promptBlock,
    prepTime,
    rejectedMealTitle,
    mealType: mealType === "breakfast" || mealType === "lunch" ? mealType : "dinner",
    selectedEquipment,
    mealSourceMode,
  });

  try {
    async function requestReplacement(retryInstruction?: string) {
      const response = await openai.chat.completions.create({
        model: isPremiumReplacement ? PLUS_MEAL_REPLACEMENT_MODEL : FREE_MEAL_REPLACEMENT_MODEL,
        response_format: { type: "json_object" },
        ...(isPremiumReplacement ? { reasoning_effort: "low" as const } : { temperature: 0.7 }),
        messages: [
          { role: "system", content: systemPrompt.trim() },
          { role: "user", content: userPrompt.trim() },
          ...(retryInstruction
            ? [{ role: "user" as const, content: retryInstruction }]
            : []),
        ],
      });

      const content = response.choices[0]?.message?.content;

      if (!content) {
        throw new Error("OpenAI returned an empty response.");
      }

      return replaceMealResponseSchema.parse(JSON.parse(content));
    }

    let parsed = await requestReplacement();

      const validateReplacement = (candidate: z.infer<typeof replaceMealResponseSchema>) => {
      const replacementHaystacks = [
        candidate.title.toLowerCase(),
        candidate.description.toLowerCase(),
        ...candidate.ingredients.map((ingredient) => ingredient.toLowerCase()),
      ];
      const blockedMatches = dietaryPreferences.blockedIngredients.filter((blocked) =>
        replacementHaystacks.some((value) => foodTermMatches(value,blocked)),
      ).concat(allergyConflicts(candidate, diet));
      const avoidedMatches = avoidanceGuidance.avoidedItems.filter((blocked) =>
        replacementHaystacks.some((value) => foodTermMatches(value,blocked)),
      );
      const pantryErrors:string[]=[]; // Pantry Only exits before provider work above.
      const equipmentViolations = findReplacementEquipmentViolations(
        candidate.title,
        candidate.description,
        selectedEquipmentSet,
      );
      const normalizedReplacementTitle = candidate.title.trim().toLowerCase();
      const titleCollision = isPremiumReplacement
        ? blockedTitles.some((title) => title === normalizedReplacementTitle)
        : false;
      const titleSimilarity = isPremiumReplacement
        ? isTooSimilarToRejectedMeal(rejectedMealTitle, candidate.title)
        : false;
      const cuisineMismatch =
        isPremiumReplacement && Boolean(cuisinePreference?.trim())
          ? !mealMatchesCuisinePreference(cuisinePreference, {
              name: candidate.title,
              notes: candidate.description,
              ingredients: candidate.ingredients,
            })
          : false;

      return {
        avoidedMatches,
        blockedMatches: [...blockedMatches,...pantryErrors],
        cuisineMismatch,
        equipmentViolations,
        titleCollision,
        titleSimilarity,
      };
    };

    let validation = validateReplacement(parsed);

      if (
        validation.blockedMatches.length > 0 ||
        validation.avoidedMatches.length > 0 ||
        validation.equipmentViolations.length > 0 ||
        validation.titleCollision ||
        validation.titleSimilarity ||
        validation.cuisineMismatch
      ) {
        parsed = await requestReplacement(
          `CRITICAL RETRY: The last replacement still missed the target. Blocked terms: ${Array.from(new Set([...validation.blockedMatches, ...validation.avoidedMatches])).join(", ") || "none"}. Equipment violations: ${validation.equipmentViolations.join(", ") || "none"}. Exact title collision: ${validation.titleCollision ? "yes" : "no"}. Too similar to rejected meal family/title: ${validation.titleSimilarity ? "yes" : "no"}. Missed the requested cuisine vibe: ${validation.cuisineMismatch ? "yes" : "no"}. Return a clearly different replacement meal.${isPremiumReplacement ? " Use a noticeably different meal family, format, or flavor lane from the rejected meal and recent picks, while still leaning toward the selected cuisine vibe." : ""}`,
        );
      validation = validateReplacement(parsed);
    }

    if (validation.blockedMatches.length > 0 || validation.avoidedMatches.length > 0) {
      return NextResponse.json(
        {
          error: `Replacement meal violated dietary restrictions or avoid rules by including blocked terms: ${Array.from(new Set([...validation.blockedMatches, ...validation.avoidedMatches])).join(", ")}`,
        },
        { status: 500 },
      );
    }

    if (validation.titleCollision || validation.titleSimilarity) {
      return NextResponse.json(
        {
          error: `Replacement meal was still too similar to a rejected or existing meal: ${parsed.title}`,
        },
        { status: 500 },
      );
    }

    if (validation.equipmentViolations.length > 0) {
      return NextResponse.json(
        {
          error: `Replacement meal required unselected equipment: ${validation.equipmentViolations.join(", ")}`,
        },
        { status: 500 },
      );
    }

    const candidateFailure=candidateOutputResponse({diet,avoidIngredients},parsed);if(candidateFailure)return candidateFailure;
    const dietarySafety = assessDiet(parsed, diet);
    if (dietarySafety.conflicts.length) return NextResponse.json({ error: "Known allergy conflict detected. Choose Replace again to generate another meal.", dietarySafety }, { status: 422 });
    const replacement=replacementIngredientItems(parsed.ingredients);
    if(parsed.prepTime>proof.maximumMinutes)return NextResponse.json({error:"Replacement exceeds the verified plan's cooking time."},{status:422});
    if(replacement.some(i=>!i.amount))return NextResponse.json({error:"Replacement measurements need review. Existing meals are unchanged."},{status:422});
    await persistOrdinaryReplacement(proof,{name:parsed.title,servings:householdSize,ingredients:replacement});
    return NextResponse.json({ ...parsed, dietarySafety,generationPlanId:proof.planId });
  } catch (error) {
    if(error instanceof RecipeProvenanceError)return NextResponse.json({code:error.code,error:error.message},{status:error.status});
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: `Schema validation failed: ${error.issues
            .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
            .join("; ")}`,
        },
        { status: 500 },
      );
    }

    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
