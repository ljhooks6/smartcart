import {optionalMealPauseResponse} from "@/lib/meal-availability";
import { candidateOutputResponse } from "@/lib/food-safety-response";
import { pantryViolations } from "@/lib/ai-food-constraints";
import { foodTermMatches, equipmentRequirementText } from "@/lib/meal-quality";
import { foodSafetyResponse } from "@/lib/food-safety-response";
import { requireProductAccess } from "@/lib/product-access";
import { requireAgreements } from "@/lib/legal-agreements";
import { assessDiet, allergyConflicts } from "@/lib/dietary-safety";
import { getRequestMembership } from "@/lib/server-membership";
import { householdRequestCheck,assertHouseholdUnchanged,householdChangedResponse } from "@/lib/household-restrictions-server";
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
import { replacementSource } from "@/lib/replacement-provenance";
import { replacementIngredientItems } from "@/lib/recipe-ingredients";

type ReplaceMealRequest = {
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
  originalRecipe?: unknown;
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

  const {
    budget,
    diet: requestedDiet,
    householdSize: requestedServings,
    combinedPantryItems,
    rejectedMealTitle,
    mealSourceMode,
    mealType,
    prepTime: requestedTime,
    adventureLevel,
    cuisinePreference: requestedCuisinePreference,
    mustHaveIngredient,
    avoidIngredients: requestedAvoid,
    existingMeals,
    currentMealsContext,
    recentRejectedMeals,
    availableEquipment: requestedEquipment,
    originalRecipe,
  } = (body as Partial<ReplaceMealRequest>) ?? {};

  if (
    typeof budget !== "number" ||
    typeof requestedDiet !== "string" ||
    !Number.isInteger(requestedServings) || requestedServings! < 1 || requestedServings! > 50 ||
    typeof combinedPantryItems !== "string" ||
    typeof rejectedMealTitle !== "string" ||
    requestedEquipment !== undefined && (!Array.isArray(requestedEquipment) || requestedEquipment.some(item => typeof item !== "string")) ||
    requestedAvoid !== undefined && typeof requestedAvoid !== "string" ||
    requestedTime !== undefined && typeof requestedTime !== "string"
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
  const source = await replacementSource(request, membership.userId, originalRecipe, rejectedMealTitle, {
    diet: requestedDiet, householdSize: requestedServings, prepTime: requestedTime,
    avoidIngredients: requestedAvoid, availableEquipment: requestedEquipment, mealSourceMode,
  });
  if ("status" in source) return NextResponse.json({ error: source.error, code: source.code }, { status: source.status });
  const { diet, avoidIngredients, availableEquipment, servings: householdSize, maximumMinutes } = source;
  const prepTime = maximumMinutes ? `${maximumMinutes} minutes` : requestedTime;
  const selectedEquipment = availableEquipment ? availableEquipment.join(", ") : "Oven, Stovetop, Microwave";
  const selectedEquipmentSet = buildEquipmentSet(availableEquipment);
  const household = await householdRequestCheck(membership.userId,{diet,avoidIngredients});
  if (household.response) return household.response;
  const householdOwner=membership.userId;
  const safetyResponse=foodSafetyResponse({diet,avoidIngredients},true);if(safetyResponse)return safetyResponse;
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
      await assertHouseholdUnchanged(householdOwner,{diet,avoidIngredients},household.snapshot!.revision);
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
      const pantryErrors=mealSourceMode === "pantry-only" ? pantryViolations(candidate.ingredients,combinedPantryItems) : [];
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
    const latestHousehold = await householdRequestCheck(membership.userId,{diet,avoidIngredients});
    if (latestHousehold.response) return latestHousehold.response;
    if (dietarySafety.conflicts.length) return NextResponse.json({ error: "Known allergy conflict detected. Choose Replace again to generate another meal.", dietarySafety }, { status: 422 });
    if (maximumMinutes && parsed.prepTime > maximumMinutes) {
      return NextResponse.json({ error: "The replacement exceeded the meal's time limit. Your original meal was kept." }, { status: 422 });
    }
    const proof = source.issue({ name: parsed.title, description: parsed.description, servings: householdSize, ingredients: replacementIngredientItems(parsed.ingredients) });
    return NextResponse.json({ ...parsed, ...proof, servings: householdSize, dietaryRestrictions: diet, dietarySafety });
  } catch (error) {
    const householdFailure=householdChangedResponse(error);if(householdFailure)return householdFailure;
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
