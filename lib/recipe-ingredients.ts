import { mergeDietaryEntries, readDiet, writeDiet } from "./dietary-safety.ts";
import type { CookMethodId } from "./cook-capability.ts";

type RecipeIngredient = { name: string; amount: string };

// Replacement responses provide complete ingredient lines. Keep those lines for
// the shared conservative parser; a missing measurement is never "1 pack".
export function replacementIngredientItems(lines:string[]){
  return lines.map(name=>({name:name.trim(),amount:"",price:0}));
}

export type RecipeSourceMetadata = { recipeMode?: "pantry-only" | "pantry-and-store"; recipeProof?: string; cookMethod?: CookMethodId; pantryBatchId?: string; occurrenceId?:string };
type RecipeSource = RecipeSourceMetadata & {
  name: string;
  notes?: string;
  description?: string;
  servings?: number;
  ingredients?: RecipeIngredient[];
};

export function formatRecipeIngredients(ingredients: RecipeIngredient[]) {
  return ingredients.map(({ name, amount }) => `${amount.trim()} ${name.trim()}`.trim());
}

// A title alone cannot identify a recipe after quantities or servings change.
export function getRecipeSourceKey(meal: RecipeSource) {
  const content = [
    meal.name,
    meal.notes ?? "",
    meal.servings,
    meal.ingredients?.map(({ name, amount }) => [name.trim(), amount.trim()]) ?? [],
  ];
  return JSON.stringify(meal.recipeProof || meal.recipeMode
    ? [meal.recipeProof, meal.recipeMode, meal.description ?? "", ...content]
    : content);
}

export function recipeSourceFields(meal: RecipeSource) {
  return {
    recipeMode: meal.recipeMode, recipeProof: meal.recipeProof,
    mealTitle: meal.name, mealNotes: meal.description || meal.notes,
    servings: meal.servings, ingredients: meal.ingredients?.length ? meal.ingredients : undefined,
  };
}

export function mealVersionKey(meal: RecipeSource & { day: string }) {
  return JSON.stringify([meal.day, getRecipeSourceKey(meal)]);
}

// Combine complete, independently checked fields. A neutral answer is meaningful
// only when it is the entire legacy value, never a fragment inside mixed text.
export function mergeRecipeDiets(...values: Array<string | undefined>) {
  const neutral = new Set(["", "none", "no preference", "no specific diet provided", "no allergies", "no known allergies", "no dietary restrictions"]);
  const stable = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const profile = readDiet(value);
    if (profile.malformed || !neutral.has(profile.legacy.trim().toLowerCase())) stable.add(value);
    else if (profile.legacy !== value) stable.add(writeDiet("", profile.settings));
  }
  return [...stable].reduce((combined, next) => combined ? mergeDietaryEntries(combined,next) : next, "") || "No preference";
}
