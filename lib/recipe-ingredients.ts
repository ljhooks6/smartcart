type RecipeIngredient = { name: string; amount: string };

// Replacement responses provide complete ingredient lines. Keep those lines for
// the shared conservative parser; a missing measurement is never "1 pack".
export function replacementIngredientItems(lines:string[]){
  return lines.flatMap(line=>parseIngredient(line).map(i=>({name:i.name,amount:i.reviewRequired?"":i.amount,price:0})));
}

type RecipeSource = {
  pantryOnly?:boolean;pantryPlanId?:string;generationPlanId?:string;pantryTimeLimit?:number;
  name: string;
  notes?: string;
  servings?: number;
  ingredients?: RecipeIngredient[];
};

export function formatRecipeIngredients(ingredients: RecipeIngredient[]) {
  return ingredients.map(({ name, amount }) => `${amount.trim()} ${name.trim()}`.trim());
}

// A title alone cannot identify a recipe after quantities or servings change.
export function getRecipeSourceKey(meal: RecipeSource) {
  const original=JSON.stringify([
    meal.name,
    meal.notes ?? "",
    meal.servings,
    meal.ingredients?.map(({ name, amount }) => [name.trim(), amount.trim()]) ?? [],
  ]);
  const source=meal.generationPlanId?original+JSON.stringify(["generation",meal.generationPlanId]):original;
  return meal.pantryOnly?source+JSON.stringify(["pantry-actions-v2",meal.pantryPlanId,meal.pantryTimeLimit]):source;
}
import {parseIngredient} from "./ingredient-quantity.ts";
