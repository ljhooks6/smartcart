import { culinaryReview, planConstraintIssues, foodTermMatches, equipmentRequirementText } from "./meal-quality";
import { availablePantryNames, distinctPantryDinners } from "./pantry-availability";
import {optionalMealPauseResponse} from "./meal-availability";
import { candidateOutputResponse } from "./food-safety-response";
import { foodSafetyResponse } from "./food-safety-response";
import { assessDiet, allergyConflicts, ingredientTexts } from "@/lib/dietary-safety";
import OpenAI from "openai";
import { pilotAIBudget } from "./beta-pilot-ai";
import {householdChangedResponse} from "./household-error";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  buildAvoidanceGuidance,
  buildAdventureLevelGuidance,
  buildCuisineGuidance,
  buildMustHaveGuidance,
  mealMatchesCuisinePreference,
  normalizeDietaryPreferences,
} from "@/lib/meal-request-normalization";
import { buildGenerateListPrompts } from "@/lib/meal-prompt-builders";
import { normalizeOptionalMeals } from "@/lib/meal-types";
import { buildMealVarietyGuidance, reviewMealVariety, type MealVarietyContext } from "./meal-variety";
import { fitPantryPlan, measuredPantry, pantryQuantityMessage, type PantryPlanInput } from "./pantry-plan-quantities";
import { cookCapability, cookMethodGuidance } from "./cook-capability";
import { cookingTimeLimitMinutes } from "./cooking-time";

type GenerateListRequest = PantryPlanInput & {
  budget: number;
  diet: string;
  householdSize: number;
  combinedPantryItems: string;
  fullyStocked?: string[];
  runningLow?: string[];
  restock?: string[];
  mustHaveIngredient?: string;
  avoidIngredients?: string;
  includeDessert?: boolean;
  includeBreakfast?: boolean;
  includeLunch?: boolean;
  adventureLevel?: string;
  cuisinePreference?: string;
  apply_upgrades?: boolean;
  existingMeals?: string;
  recentRejectedMeals?: string[];
  availableEquipment?: string[];
  prepTime?: string;
  mealSourceMode?: "pantry-and-store" | "pantry-only";
};

const ingredientSchema = z.object({
  name: z.string().min(1),
  amount: z.string().min(1),
  price: z.number().min(0.01),
});

const mealSchema = z.object({
  day: z.string().min(1),
  name: z.string().min(1),
  servings: z.number().int().positive().optional(),
  notes: z.string().min(1).optional(),
  description: z.string().min(1).max(1000).optional(),
  prep_time_minutes: z.number().int().positive().optional(),
  cookMethod: z.string().max(60).optional(),
  ingredients: z.array(ingredientSchema).min(1),
  imageUrl: z.string().url().optional(),
});

const groceryItemSchema = z.object({
  category: z.string().min(1),
  item: z.string().min(1),
  estimated_price: z.number().nonnegative(),
});

const dessertSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  prep_time_minutes: z.number().int().positive().optional(),
  cookMethod: z.string().max(60).optional(),
  ingredients: z.array(ingredientSchema).min(1),
  imageUrl: z.string().url().optional(),
});

const aiGenerateListResponseSchema = z.object({
  meals: z.array(mealSchema).length(7),
  breakfasts: z.array(mealSchema).max(3).default([]),
  lunches: z.array(mealSchema).max(3).default([]),
  estimated_total_cost: z.number().nonnegative(),
  budget_summary: z.string().min(1),
  upgrade_available: z.boolean(),
  desserts: z.array(dessertSchema).max(2).default([]),
});

type GenerateListResponse = z.infer<typeof aiGenerateListResponseSchema> & {
  restock_items: Array<z.infer<typeof groceryItemSchema>>;
};

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  maxRetries: 0,
  timeout: 45000,
});

const OPENAI_REQUEST_TIMEOUT_MS = 45000;
const PLUS_OPENAI_REQUEST_TIMEOUT_MS = 90000;
const FREE_MEAL_GENERATION_MODEL = "gpt-4.1";
const PLUS_MEAL_GENERATION_MODEL = "gpt-6.1-sol";

function estimateRestockPrice(itemName: string) {
  const normalized = itemName.trim().toLowerCase();
  let estimate = 3;

  if (
    normalized.includes("steak") ||
    normalized.includes("salmon") ||
    normalized.includes("shrimp") ||
    normalized.includes("seafood")
  ) {
    estimate = 10;
  } else if (
    normalized.includes("chicken") ||
    normalized.includes("pork") ||
    normalized.includes("beef") ||
    normalized.includes("cheese")
  ) {
    estimate = 6;
  } else if (
    normalized.includes("oil") ||
    normalized.includes("sauce") ||
    normalized.includes("butter") ||
    normalized.includes("milk")
  ) {
    estimate = 4;
  } else if (
    normalized.includes("rice") ||
    normalized.includes("pasta") ||
    normalized.includes("beans") ||
    normalized.includes("carrots") ||
    normalized.includes("produce") ||
    normalized.includes("potatoes")
  ) {
    estimate = 2;
  }

  return Math.max(1, estimate);
}

function findBlockedContentMatches(
  meals: Array<z.infer<typeof mealSchema>>,
  blockedIngredients: string[],
) {
  if (blockedIngredients.length === 0) {
    return [];
  }

  const loweredBlocked = blockedIngredients.map((item) => item.toLowerCase());

  return meals.flatMap((meal) => {
    const haystacks = [
      meal.name.toLowerCase(),
      meal.notes?.toLowerCase() ?? "",
      meal.description?.toLowerCase() ?? "",
      ...meal.ingredients.map((ingredient) => ingredient.name.toLowerCase()),
    ];

    return loweredBlocked.filter((blocked) =>
      haystacks.some((value) => foodTermMatches(value,blocked)),
    );
  });
}

function normalizeGeneratedMeals(
  meals: Array<z.infer<typeof mealSchema>>,
  householdSize: number,
) {
  return meals.map((meal, index) => ({
    ...meal,
    day: meal.day || `Day ${index + 1}`,
    servings: meal.servings ?? householdSize,
    notes:
      meal.notes?.trim() ||
      `A practical dinner built around ${meal.ingredients
        .slice(0, 3)
        .map((ingredient) => ingredient.name)
        .join(", ")}.`,
  }));
}

function findRepeatedSignatureTitleWords(meals: Array<z.infer<typeof mealSchema>>) {
  const trackedWords = {
    cumin: 3,
    paprika: 3,
    garlic: 3,
    cajun: 2,
    chipotle: 2,
    jerk: 2,
    curry: 2,
    teriyaki: 2,
    bbq: 2,
    "lemon pepper": 2,
  } as const;

  const counts = new Map<string, number>();

  meals.forEach((meal) => {
    const loweredTitle = meal.name.toLowerCase();
    Object.keys(trackedWords).forEach((word) => {
      if (loweredTitle.includes(word)) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    });
  });

  return Array.from(counts.entries())
    .filter(([word, count]) => count >= trackedWords[word as keyof typeof trackedWords])
    .map(([word]) => word);
}

function buildEquipmentSet(availableEquipment?: string[]) {
  return new Set(
    (Array.isArray(availableEquipment) ? availableEquipment : [])
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function findEquipmentViolations(
  meals: Array<z.infer<typeof mealSchema>>,
  selectedEquipmentSet: Set<string>,
) {
  const violations: string[] = [];

  meals.forEach((meal) => {
    const haystack = equipmentRequirementText(`${meal.name} ${meal.notes ?? ""} ${meal.description ?? ""}`);

    if (!selectedEquipmentSet.has("Oven")) {
      if (
        /\bbaked\b|\broasted\b|\bsheet[- ]pan\b|\bcasserole\b|\bgratin\b|\bbroiled\b/.test(
          haystack,
        )
      ) {
        violations.push(`Oven required for "${meal.name}"`);
      }
    }

    if (!selectedEquipmentSet.has("Grill")) {
      if (/\bgrilled\b|\bon the grill\b|\bchar[- ]grilled\b/.test(haystack)) {
        violations.push(`Grill required for "${meal.name}"`);
      }
    }

    if (!selectedEquipmentSet.has("Air Fryer")) {
      if (/\bair fryer\b|\bair[- ]fried\b/.test(haystack)) {
        violations.push(`Air Fryer required for "${meal.name}"`);
      }
    }

    if (!selectedEquipmentSet.has("Slow Cooker")) {
      if (/\bslow cooker\b|\bcrockpot\b/.test(haystack)) {
        violations.push(`Slow Cooker required for "${meal.name}"`);
      }
    }

    if (!selectedEquipmentSet.has("Blender")) {
      if (/\bblender\b|\bblended\b|\bpur[eé]ed\b/.test(haystack)) {
        violations.push(`Blender required for "${meal.name}"`);
      }
    }
  });

  return Array.from(new Set(violations));
}

function findMissingSelectedEquipmentUsage(
  meals: Array<z.infer<typeof mealSchema>>,
  selectedEquipmentSet: Set<string>,
) {
  const haystacks = meals.map((meal) => `${meal.name} ${meal.notes ?? ""}`.toLowerCase());
  const missing: string[] = [];

  if (
    selectedEquipmentSet.has("Air Fryer") &&
    !haystacks.some((value) => /\bair fryer\b|\bair[- ]fried\b/.test(value))
  ) {
    missing.push("Air Fryer");
  }

  if (
    selectedEquipmentSet.has("Slow Cooker") &&
    !haystacks.some((value) => /\bslow cooker\b|\bcrockpot\b/.test(value))
  ) {
    missing.push("Slow Cooker");
  }

  if (
    selectedEquipmentSet.has("Grill") &&
    !haystacks.some((value) => /\bgrilled\b|\bon the grill\b|\bchar[- ]grilled\b/.test(value))
  ) {
    missing.push("Grill");
  }

  return missing;
}

function inferPrimaryProtein(meal: z.infer<typeof mealSchema>) {
  const haystack = `${meal.name} ${meal.notes ?? ""} ${meal.ingredients
    .map((ingredient) => ingredient.name)
    .join(" ")}`.toLowerCase();

  if (/\bground chicken\b|\bchicken\b/.test(haystack)) {
    return "chicken";
  }
  if (/\bground turkey\b|\bturkey\b/.test(haystack)) {
    return "turkey";
  }
  if (/\bground beef\b|\bbeef\b|\bsteak\b/.test(haystack)) {
    return "beef";
  }
  if (/\bpork\b|\bsausage\b|\bham\b/.test(haystack)) {
    return "pork";
  }
  if (/\bshrimp\b/.test(haystack)) {
    return "shrimp";
  }
  if (/\bsalmon\b|\bfish\b|\btilapia\b|\bcod\b/.test(haystack)) {
    return "fish";
  }
  if (/\btofu\b/.test(haystack)) {
    return "tofu";
  }
  if (/\bbean\b|\blentil\b|\bchickpea\b/.test(haystack)) {
    return "legume";
  }

  return "other";
}

function findOverusedProteins(meals: Array<z.infer<typeof mealSchema>>) {
  const counts = new Map<string, number>();

  meals.forEach((meal) => {
    const protein = inferPrimaryProtein(meal);
    if (!protein || protein === "other") {
      return;
    }
    counts.set(protein, (counts.get(protein) ?? 0) + 1);
  });

  return Array.from(counts.entries())
    .filter(([, count]) => count > 2)
    .map(([protein, count]) => `${protein} (${count})`);
}

function inferMealFamily(meal: z.infer<typeof mealSchema>) {
  const title = meal.name.toLowerCase();

  const families = [
    "burger",
    "wrap",
    "taco",
    "quesadilla",
    "pasta",
    "spaghetti",
    "curry",
    "stir-fry",
    "skillet",
    "sheet-pan",
    "bowl",
    "soup",
    "salad",
    "sandwich",
    "casserole",
  ] as const;

  for (const family of families) {
    const matcher =
      family === "stir-fry"
        ? /\bstir[- ]fry\b/
        : family === "sheet-pan"
          ? /\bsheet[- ]pan\b/
          : new RegExp(`\\b${family.replace("-", "[- ]")}\\b`);

    if (matcher.test(title)) {
      return family;
    }
  }

  return "other";
}

function findRepeatedMealFamilies(meals: Array<z.infer<typeof mealSchema>>) {
  const counts = new Map<string, number>();

  meals.forEach((meal) => {
    const family = inferMealFamily(meal);
    if (!family || family === "other") {
      return;
    }
    counts.set(family, (counts.get(family) ?? 0) + 1);
  });

  return Array.from(counts.entries())
    .filter(([, count]) => count > 2)
    .map(([family, count]) => `${family} (${count})`);
}

function countCuisineAlignedMeals(
  meals: Array<z.infer<typeof mealSchema>>,
  cuisinePreference?: string,
) {
  return meals.filter((meal) => mealMatchesCuisinePreference(cuisinePreference, meal)).length;
}

export async function generateMealPlan(body: unknown, plan: "free" | "plus", onUsage?: (details: unknown) => void, varietyContext: MealVarietyContext = {}, beforeProvider?:()=>Promise<void>, requireCookMethods = true) {
  const paused=optionalMealPauseResponse(body);if(paused)return paused;
  const pilotBudget = await pilotAIBudget(body); if (pilotBudget) return pilotBudget;
  const {
    budget,
    diet,
    householdSize,
    combinedPantryItems,
    fullyStocked,
    runningLow,
    restock,
    mustHaveIngredient,
    avoidIngredients,
    includeDessert,
    includeBreakfast,
    includeLunch,
    adventureLevel,
    cuisinePreference: requestedCuisinePreference,
    apply_upgrades,
    existingMeals,
    recentRejectedMeals,
    availableEquipment,
    prepTime,
    mealSourceMode,
    pantryInventory,
  } =
    (body as Partial<GenerateListRequest>) ?? {};
  const normalizedMealSourceMode =
    mealSourceMode === "pantry-only" ? "pantry-only" : "pantry-and-store";
  const pantryOnly = normalizedMealSourceMode === "pantry-only";
  const guidedPantry = pantryOnly && requireCookMethods;
  const available = availablePantryNames({ combinedPantryItems, fullyStocked, runningLow, restock });
  const stockInput = { combinedPantryItems, fullyStocked, runningLow, restock, pantryInventory };
  const measured = pantryOnly ? measuredPantry(stockInput) : [];
  const dinnerCountInstruction = pantryOnly
    ? "Return up to 7 distinct feasible dinners, or an empty meals array if none are possible. Never pad the result with renamed duplicates."
    : "Return exactly 7 dinner meals.";
  const responseSchema = pantryOnly ? aiGenerateListResponseSchema.extend({
    meals: z.array(mealSchema.extend({
      ingredients: z.array(ingredientSchema.extend({ price: z.number().nonnegative().default(0) })).min(1),
    })).max(7),
    desserts: z.array(dessertSchema.extend({
      ingredients: z.array(ingredientSchema.extend({ price: z.number().nonnegative().default(0) })).min(1),
    })).max(2).default([]),
  }) : aiGenerateListResponseSchema;

  const selectedEquipment =
    Array.isArray(availableEquipment) && availableEquipment.length > 0
      ? availableEquipment.join(", ")
      : "Oven, Stovetop, Microwave";
  const selectedEquipmentSet = buildEquipmentSet(availableEquipment?.length ? availableEquipment : ["Oven", "Stovetop", "Microwave"]);

  if (
    typeof budget !== "number" ||
    typeof diet !== "string" ||
    typeof householdSize !== "number" ||
    typeof combinedPantryItems !== "string"
  ) {
    return NextResponse.json(
      {
        error:
          "Missing required fields: budget, diet, householdSize, combinedPantryItems",
      },
      { status: 400 },
    );
  }
  if (pantryOnly && !available.length) {
    return NextResponse.json({ code: "PANTRY_INPUT_EMPTY", error: "Add an on-hand pantry ingredient, update items marked Need to buy, or choose Pantry + store pickup.", retryable: false }, { status: 400 });
  }
  if (pantryOnly && !measured.length) {
    return NextResponse.json({ code: "PANTRY_MEASUREMENT_REQUIRED", error: pantryQuantityMessage, retryable: false }, { status: 422 });
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY is missing." },
      { status: 500 },
    );
  }

  const safetyResponse=foodSafetyResponse({diet,avoidIngredients},true);if(safetyResponse)return safetyResponse;
  const isPlusGeneration = plan === "plus";
  const cuisinePreference = isPlusGeneration && typeof requestedCuisinePreference === "string" ? requestedCuisinePreference : "";

  const dietaryPreferences = normalizeDietaryPreferences(diet);
  const mustHaveGuidance = buildMustHaveGuidance(mustHaveIngredient);
  const adventureGuidance = buildAdventureLevelGuidance(adventureLevel);
  const cuisineGuidance = buildCuisineGuidance(cuisinePreference);
  const avoidanceGuidance = buildAvoidanceGuidance(avoidIngredients);
  const varietyInput = { existingMeals, recentRejectedMeals, mustHaveIngredient, mealSourceMode };

  const { systemPrompt, userPrompt } = buildGenerateListPrompts({
    adventureGuidance: adventureGuidance.generationBlock,
    adventureLevel: adventureLevel?.trim() || "No preference provided",
    applyUpgrades: Boolean(apply_upgrades),
    avoidancePromptBlock: avoidanceGuidance.promptBlock,
    budget,
    combinedPantryItems: pantryOnly ? measured.map(item => item.name).join(", ") : combinedPantryItems,
    cuisinePromptBlock: cuisineGuidance.promptBlock,
    dietaryPromptBlock: dietaryPreferences.promptBlock,
    existingMeals: existingMeals?.trim() || "None provided",
    varietyGuidance: buildMealVarietyGuidance(varietyInput, varietyContext),
    fullyStocked: !pantryOnly && Array.isArray(fullyStocked) ? fullyStocked : [],
    householdSize,
    includeDessert: Boolean(includeDessert),
    includeBreakfast: Boolean(includeBreakfast),
    includeLunch: Boolean(includeLunch),
    mustHavePromptBlock: mustHaveGuidance.promptBlock,
    prepTime,
    restock:
      normalizedMealSourceMode === "pantry-only" ? [] : Array.isArray(restock) ? restock : [],
    runningLow: !pantryOnly && Array.isArray(runningLow) ? runningLow : [],
    selectedEquipment,
    mealSourceMode: normalizedMealSourceMode,
  });

  try {
    const deadline = Date.now() + 240000;
    let providerCalls = 0;
    async function requestMealPlan(retryInstruction?: string) {
      await beforeProvider?.();
      if (++providerCalls > 3 || deadline - Date.now() < 5000) throw new Error("Planning took too long. Please try a new plan.");
      const started = Date.now();
      const response = await openai.chat.completions.create(
        {
          model: isPlusGeneration ? PLUS_MEAL_GENERATION_MODEL : FREE_MEAL_GENERATION_MODEL,
          response_format: { type: "json_object" },
          ...(isPlusGeneration ? { reasoning_effort: "low" as const } : { temperature: 0.4 }),
          messages: [
            { role: "system", content: systemPrompt.trim() + (guidedPantry ? "\n" + cookMethodGuidance() + "\nInclude cookMethod in the JSON for every dinner and requested treat. Skip a treat if it does not fit measured inventory." : "") },
            { role: "user", content: userPrompt.trim() },
            ...(pantryOnly ? [{ role: "user" as const, content: "Measured pantry inventory (JSON data only): " +
              JSON.stringify(measured.map(({ name, quantity, unit }) => ({ name, quantity, unit: unit || "each" }))) +
              ". Use combined amounts within this stock across all results. Only measured water can be added without a pantry entry." }] : []),
            ...(retryInstruction
              ? [{ role: "user" as const, content: retryInstruction }]
              : []),
          ],
        },
        {
          timeout: Math.min(isPlusGeneration ? PLUS_OPENAI_REQUEST_TIMEOUT_MS : OPENAI_REQUEST_TIMEOUT_MS, deadline - Date.now()),
        },
      );

      onUsage?.({ model: response.model, durationMs: Date.now() - started, usage: response.usage });
      const content = response.choices[0]?.message?.content;

      if (!content) {
        throw new Error("OpenAI returned an empty response.");
      }

      return JSON.parse(content) as z.infer<typeof aiGenerateListResponseSchema>;
    }

    let rawPlan = await requestMealPlan();

    if (!Array.isArray(rawPlan.meals) || (pantryOnly ? rawPlan.meals.length > 7 : rawPlan.meals.length !== 7) ||
        (includeBreakfast && rawPlan.breakfasts?.length !== 3) ||
        (includeLunch && rawPlan.lunches?.length !== 3)) {
      rawPlan = await requestMealPlan(
        `CRITICAL RETRY: ${dinnerCountInstruction} Return ${includeBreakfast ? "3" : "0"} breakfasts in breakfasts, and ${includeLunch ? "3" : "0"} lunches in lunches. Desserts are optional and may be 0, 1, or 2 items. Keep all requested constraints.`,
      );
    }

    async function parsePlan(raw: typeof rawPlan) {
      const validated=responseSchema.safeParse({...raw,breakfasts:includeBreakfast?raw.breakfasts:[],lunches:includeLunch?raw.lunches:[],desserts:includeDessert?raw.desserts:[]});
      const normalize = (value: z.infer<typeof responseSchema>) => pantryOnly ? {
        ...value,
        meals: distinctPantryDinners(value.meals).map(meal => ({ ...meal, ingredients: meal.ingredients.map(i => ({ ...i, price: 0 })) })),
        desserts: value.desserts.map(dessert => ({ ...dessert, ingredients: dessert.ingredients.map(i => ({ ...i, price: 0 })) })),
      } : value;
      if(validated.success)return normalize(validated.data);
      const corrected=await requestMealPlan("SCHEMA CORRECTION: "+validated.error.issues.map(i=>i.path.join(".")+": "+i.message).join("; ")+(pantryOnly ? ". Pantry ingredients have zero additional purchase cost; use price 0." : ". Use strictly positive ingredient prices; omit water from priced ingredients.")+" "+dinnerCountInstruction+" Preserve every original constraint and finished-dish description.");
      return normalize(responseSchema.parse({...corrected,breakfasts:includeBreakfast?corrected.breakfasts:[],lunches:includeLunch?corrected.lunches:[],desserts:includeDessert?corrected.desserts:[]}));
    }
    let parsed = await parsePlan(rawPlan);
    parsed = {
      ...parsed,
      meals: normalizeGeneratedMeals(parsed.meals, householdSize),
    };
    const constraintInput = {budget,householdSize,mealSourceMode:normalizedMealSourceMode,combinedPantryItems,fullyStocked,runningLow,restock,prepTime};
    const methodLimit = cookingTimeLimitMinutes(prepTime) ?? 240;
    const eligibleMethods = <T extends {cookMethod?:string;servings?:number;ingredients:{name:string;amount:string}[]}>(dishes:T[], treat=false) => {
      if (!guidedPantry) return dishes;
      return dishes.flatMap(meal => {
        if ((meal.cookMethod==="fruit-cups-v1")!==treat || (meal.servings??householdSize)!==householdSize) return [];
        const match = cookCapability({method:meal.cookMethod, ingredients:meal.ingredients, servings:householdSize,
          equipment:availableEquipment ?? ["Oven","Stovetop","Microwave"], maximumMinutes:methodLimit});
        return match.ready ? [{...meal,...(treat?{title:match.title}:{name:match.title}),cookMethod:match.methodId,prep_time_minutes:match.totalMinutes}] : [];
      });
    };
    const eligiblePlan = () => guidedPantry ? {...parsed,meals:eligibleMethods(parsed.meals),desserts:eligibleMethods(parsed.desserts,true)} : parsed;
    const finalDishSet=()=>{
      const selected=eligiblePlan();
      return [...selected.meals,...selected.breakfasts,...selected.lunches,...selected.desserts.map(d=>({...d,name:d.title,notes:d.description,day:"Dessert"}))];
    };
    let constraintIssues = planConstraintIssues(eligiblePlan(),constraintInput);
    let blockedMatches = findBlockedContentMatches(
      finalDishSet(),
      [...dietaryPreferences.blockedIngredients, ...avoidanceGuidance.avoidedItems],
    ).concat(allergyConflicts(eligiblePlan(), diet));
    let repeatedSignatureWords = findRepeatedSignatureTitleWords(parsed.meals);
    let equipmentViolations = findEquipmentViolations(finalDishSet(), selectedEquipmentSet);
    let missingSelectedEquipmentUsage = findMissingSelectedEquipmentUsage(
      parsed.meals,
      selectedEquipmentSet,
    );
    let overusedProteins = normalizedMealSourceMode === "pantry-only" ? [] : findOverusedProteins(parsed.meals);
    let repeatedMealFamilies = findRepeatedMealFamilies(parsed.meals);
    let cuisineAlignedMeals = countCuisineAlignedMeals(parsed.meals, cuisinePreference);

    if (
      blockedMatches.length > 0 || constraintIssues.length > 0 ||
      equipmentViolations.length > 0
    ) {
      rawPlan = await requestMealPlan(
        `CRITICAL RETRY: ${constraintIssues.join("; ")} Fix these issues and return a fresh plan with valid JSON only. Blocked diet or avoidance terms found: ${Array.from(new Set(blockedMatches)).join(", ") || "none"}. Repeated signature flavor/title words found: ${repeatedSignatureWords.join(", ") || "none"}. Equipment rule violations found: ${equipmentViolations.join(", ") || "none"}. ${dinnerCountInstruction} Desserts may be 0, 1, or 2 items.`,
      );
      parsed = await parsePlan(rawPlan);
      parsed = {
        ...parsed,
        meals: normalizeGeneratedMeals(parsed.meals, householdSize),
      };
      blockedMatches = findBlockedContentMatches(
        finalDishSet(),
        [...dietaryPreferences.blockedIngredients, ...avoidanceGuidance.avoidedItems],
      ).concat(allergyConflicts(eligiblePlan(), diet));
      repeatedSignatureWords = findRepeatedSignatureTitleWords(parsed.meals);
      equipmentViolations = findEquipmentViolations(finalDishSet(), selectedEquipmentSet);
      missingSelectedEquipmentUsage = findMissingSelectedEquipmentUsage(
        parsed.meals,
        selectedEquipmentSet,
      );
      overusedProteins = normalizedMealSourceMode === "pantry-only" ? [] : findOverusedProteins(parsed.meals);
      repeatedMealFamilies = findRepeatedMealFamilies(parsed.meals);
      cuisineAlignedMeals = countCuisineAlignedMeals(parsed.meals, cuisinePreference);
    }

    if (
      isPlusGeneration && !pantryOnly &&
      (
        culinaryReview(parsed).issues.length > 0 ||
        repeatedSignatureWords.length > 0 ||
        missingSelectedEquipmentUsage.length > 0 ||
        overusedProteins.length > 0 ||
        repeatedMealFamilies.length > 0 ||
        (Boolean(cuisinePreference?.trim()) && cuisineAlignedMeals < 3)
      )
    ) {
      rawPlan = await requestMealPlan(
        `PLUS REFINEMENT RETRY: ${culinaryReview(parsed).issues.join("; ")} Keep the same budget, diet, pantry, and prep-time constraints, but improve the weekly plan quality. Fix these soft-quality issues: missing selected special equipment usage: ${missingSelectedEquipmentUsage.join(", ") || "none"}. Overused proteins: ${overusedProteins.join(", ") || "none"}. Repeated meal families: ${repeatedMealFamilies.join(", ") || "none"}. Cuisine alignment count for the requested cuisine vibe is currently ${cuisineAlignedMeals} out of 7 and should fit the requested cuisine when available ingredients support it; constraints outrank diversity. Return a noticeably more varied, balanced weekly plan with exactly 7 dinner meals and valid JSON only. Desserts may be 0, 1, or 2 items.`,
      );
      parsed = await parsePlan(rawPlan);
      parsed = {
        ...parsed,
        meals: normalizeGeneratedMeals(parsed.meals, householdSize),
      };
      blockedMatches = findBlockedContentMatches(
        [...parsed.meals, ...parsed.breakfasts, ...parsed.lunches,...parsed.desserts.map(d=>({...d,name:d.title,notes:d.description,day:"Dessert"}))],
        [...dietaryPreferences.blockedIngredients, ...avoidanceGuidance.avoidedItems],
      ).concat(allergyConflicts(parsed, diet));
      repeatedSignatureWords = findRepeatedSignatureTitleWords(parsed.meals);
      equipmentViolations = findEquipmentViolations([...parsed.meals, ...parsed.breakfasts, ...parsed.lunches,...parsed.desserts.map(d=>({...d,name:d.title,notes:d.description,day:"Dessert"}))], selectedEquipmentSet);
      missingSelectedEquipmentUsage = findMissingSelectedEquipmentUsage(
        parsed.meals,
        selectedEquipmentSet,
      );
      overusedProteins = findOverusedProteins(parsed.meals);
      repeatedMealFamilies = findRepeatedMealFamilies(parsed.meals);
      cuisineAlignedMeals = countCuisineAlignedMeals(parsed.meals, cuisinePreference);
    }

    const stockCheck = () => { const proposed=eligiblePlan();return fitPantryPlan(proposed.meals,proposed.desserts,stockInput); };
    const initialStock = pantryOnly ? stockCheck() : null;
    const remainingHardIssues=[...planConstraintIssues(eligiblePlan(),constraintInput),...equipmentViolations,...blockedMatches,
      ...(guidedPantry && parsed.meals.length && !eligiblePlan().meals.length ? ["No candidate fits a supported cookMethod. Use exact method quantities, equipment and time with the available forms, or return no meals."] : []),
      ...(initialStock && !initialStock.meals.length && initialStock.rejections.length ?
        ["Use exact forms and compatible measured units. Some proposed measurements or cumulative stock failed. Return fewer complete options before requesting stock that is unavailable."] : [])];
    if(remainingHardIssues.length && providerCalls<3) {
      rawPlan=await requestMealPlan("FINAL CONSTRAINT CORRECTION: "+remainingHardIssues.join("; ")+". Do not relax constraints. No blender means no blended or pureed components; choose a recipe using the selected hardware. Preserve actual dish quality and descriptions. "+dinnerCountInstruction+(pantryOnly ? " Use price 0 for on-hand ingredients." : " Preserve positive ingredient prices."));
      parsed=await parsePlan(rawPlan);parsed={...parsed,meals:normalizeGeneratedMeals(parsed.meals,householdSize)};
      blockedMatches=findBlockedContentMatches(finalDishSet(),[...dietaryPreferences.blockedIngredients,...avoidanceGuidance.avoidedItems]).concat(allergyConflicts(eligiblePlan(),diet));
      equipmentViolations=findEquipmentViolations(finalDishSet(),selectedEquipmentSet);
    }
    constraintIssues = planConstraintIssues(eligiblePlan(),constraintInput);
    if (constraintIssues.length) return NextResponse.json({code: constraintIssues.some(issue => issue.startsWith("Pantry-only ingredient unavailable")) ? "PANTRY_INGREDIENT_UNAVAILABLE" : "PLAN_CONSTRAINTS_UNSATISFIED", error:"The plan could not meet your constraints. "+constraintIssues.join(" ")+(pantryOnly ? " Review on-hand ingredients or choose Pantry + store pickup." : ""),retryable:false},{status:422});
    if (pantryOnly && parsed.meals.length === 0) return NextResponse.json({code:"PANTRY_NO_FEASIBLE_MEALS",error:"No dinner suggestions could be made from the listed ingredients with your current time, equipment and dietary settings. Add more on-hand ingredients or choose Pantry + store pickup. Keep your dietary restrictions entered.",retryable:false},{status:422});
    if (blockedMatches.length > 0) {
      return NextResponse.json(
        {
          code: "PLAN_CONSTRAINTS_UNSATISFIED",
          error: "The generated options could not meet your dietary or ingredient exclusions. Keep those restrictions entered. Try again, or add more compatible on-hand ingredients when using Pantry Only.",
          retryable: false,
        },
        { status: 422 },
      );
    }

    if (equipmentViolations.length > 0) {
      return NextResponse.json(
        {
          code: "PLAN_CONSTRAINTS_UNSATISFIED",
          error: "The generated options required equipment you did not select. Review your actual kitchen equipment or try different on-hand ingredients. No incompatible plan was returned.",
          retryable: false,
        },
        { status: 422 },
      );
    }

    const selectedStock = pantryOnly ? stockCheck() : null;
    if (selectedStock) {
      if (!selectedStock.meals.length) {
        if (guidedPantry && !eligiblePlan().meals.length) return NextResponse.json({
          code: "PANTRY_COOK_METHOD_UNAVAILABLE",
          error: "No dinner matched the cooking methods, forms, time and equipment currently supported for Pantry Only. Check your measured pantry or choose Pantry + store pickup.",
          retryable: false,
        }, { status: 422 });
        const incompatible = selectedStock.rejections.some(({code}) => ["measurement", "unit", "form"].includes(code));
        return NextResponse.json({
          code: incompatible ? "PANTRY_MEASUREMENT_INCOMPATIBLE" : "PANTRY_STOCK_INSUFFICIENT",
          error: incompatible
            ? "The generated meals used amounts or preparation forms that couldn't be matched to your pantry. Check the listed forms and units, then try again."
            : "No complete dinner fits the measured amounts and your current choices. Add or update on-hand amounts, or use Pantry + store pickup.",
          retryable: false,
        }, { status: 422 });
      }
      const measuredDescription = (ingredients: {name:string}[]) => `Uses ${ingredients.map(item => item.name).join(", ")}. Only the listed amounts are included.`;
      parsed = {
        ...parsed,
        meals: selectedStock.meals.map(meal => ({
          ...meal,
          description: measuredDescription(meal.ingredients),
          notes: "Use the exact quantities and preparation forms listed. Recheck your pantry before cooking.",
        })),
        desserts: selectedStock.desserts.map(dessert => ({ ...dessert, description: measuredDescription(dessert.ingredients) })),
      };
    }

    const optionalMeals = [
      ...normalizeOptionalMeals(includeBreakfast ? parsed.breakfasts : [], "breakfast", householdSize),
      ...normalizeOptionalMeals(includeLunch ? parsed.lunches : [], "lunch", householdSize),
    ];
    if ((includeBreakfast && parsed.breakfasts.length !== 3) || (includeLunch && parsed.lunches.length !== 3)) {
      throw new Error("The plan did not include all requested breakfast or lunch options. Please try again.");
    }
    const optionalBlocked = findBlockedContentMatches(optionalMeals, [...dietaryPreferences.blockedIngredients, ...avoidanceGuidance.avoidedItems]);
    const optionalEquipment = findEquipmentViolations(optionalMeals, selectedEquipmentSet);
    if (optionalBlocked.length || optionalEquipment.length) {
      throw new Error("Breakfast or lunch options did not meet your dietary, avoidance, or equipment settings. Please try again.");
    }
    const allMeals = [...parsed.meals, ...optionalMeals].map(meal=>({...meal,dietaryRestrictions:diet}));

    const deterministicRestockItems = (
      normalizedMealSourceMode === "pantry-only"
        ? []
        : Array.isArray(restock)
          ? restock
          : []
    )
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => ({
        category: "Restock",
        item: `${item} [RESTOCK]`,
        estimated_price: Math.max(1, estimateRestockPrice(item)),
      }));

    const recalculatedTotal =
      allMeals.reduce(
        (sum, meal) =>
          sum +
          meal.ingredients.reduce(
            (ingredientSum, ingredient) =>
              ingredientSum + ingredient.price,
            0,
          ),
        0,
      ) +
      parsed.desserts.reduce((sum,dessert)=>sum+dessert.ingredients.reduce((s,i)=>s+i.price,0),0) +
      deterministicRestockItems.reduce(
        (sum, item) => sum + item.estimated_price,
        0,
      );

    if (normalizedMealSourceMode !== "pantry-only" && recalculatedTotal > budget+0.01) return NextResponse.json({error:"The estimated plan including desserts and restock exceeds your budget. No plan was saved.",retryable:false},{status:422});
    const candidateFailure=candidateOutputResponse({diet,avoidIngredients},{...parsed,restock_items:deterministicRestockItems});if(candidateFailure)return candidateFailure;
    const dietarySafety = assessDiet({ ...parsed, restock_items: deterministicRestockItems }, diet);
    if (dietarySafety.conflicts.length) return NextResponse.json({ error: "Known allergy conflict detected. Generate a new plan; no rejected plan was saved.", dietarySafety }, { status: 422 });
    return NextResponse.json({
      dietarySafety,
      ...parsed,
      ...(pantryOnly ? { planning_notice: guidedPantry
        ? `${parsed.meals.length} of up to 7 dinner options fit your measured pantry and have supported Cook steps. Some ingredients or methods may limit the number of options. Confirm your current stock before cooking.${includeDessert && !parsed.desserts.length ? " No requested Sweet Treat fit the remaining measured stock and supported method." : ""}`
        : `${parsed.meals.length} dinner option(s) fit the measured amounts you entered. Recheck your pantry before cooking.`, upgrade_available: false } : {}),
      // No extra provider call or retry is made for this culinary preference.
      varietyReview: reviewMealVariety(parsed.meals.map(meal => meal.name), varietyInput, varietyContext),
      meals: allMeals,
      breakfasts: includeBreakfast ? parsed.breakfasts : [],
      lunches: includeLunch ? parsed.lunches : [],
      restock_items: deterministicRestockItems,
      estimated_total_cost: recalculatedTotal,
      desserts: parsed.desserts.map(d=>({...d,dietaryRestrictions:diet})),
    });
  } catch (error) {
    const householdFailure=householdChangedResponse(error);if(householdFailure)return householdFailure;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          code: "GENERATION_RESPONSE_INVALID",
          error: "The generated response was missing required recipe information. Please try again with the same dietary restrictions.",
        },
        { status: 500 },
      );
    }

    const providerError = error as { status?: number; code?: string; headers?: Record<string, string> };
    const retryable = (providerError.status === 429 && providerError.code !== "insufficient_quota") || providerError.status === 503;
    if (retryable) {
      const hint = providerError.headers?.["retry-after"];
      const seconds = hint ? Number(hint) || Math.ceil((Date.parse(hint)-Date.now())/1000) : 30;
      return NextResponse.json({ error: "MealCaddie is busy. Your plan will try again shortly.", retryable: true },
        { status: 503, headers: { "Retry-After": String(Math.max(30, Number.isFinite(seconds) ? seconds : 30)) } });
    }
    return NextResponse.json({ code: error instanceof SyntaxError ? "GENERATION_RESPONSE_INVALID" : "GENERATION_PROVIDER_FAILED", error: "We couldn't finish this plan. Please try a new plan with your dietary restrictions kept in place." }, { status: 500 });
  }
}
