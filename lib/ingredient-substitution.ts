import { ingredientViolations, type FoodPreferences } from "./ai-food-constraints.ts";
import { readDiet } from "./dietary-safety.ts";
import { readIngredientIdentity } from "./ingredient-identity.ts";
import { measuredUnit, unitDefinition, type Quantity } from "./ingredient-quantity.ts";

// A narrow culinary suggestion only. Never used by the measured allocator
// unless a future reviewed recipe actually adopts the alternative as an input.
// PR #20 restrictions are also required at the server request boundary.
export function assessSubstitution(original: string, alternative: string, amount: Quantity, context: FoodPreferences & { method: string; minutesAvailable: number }) {
  const from = readIngredientIdentity(original);
  const to = readIngredientIdentity(alternative);
  if (!from || !to) return { state: "unresolved", reason: "ingredient" } as const;
  const diet = readDiet(context.diet);
  if (diet.malformed || diet.legacy.trim() && !/^(?:none|no preference)$/i.test(diet.legacy.trim()) ||
      diet.settings.allergies.length || diet.settings.customAllergies || diet.settings.intolerances || diet.settings.medical ||
      ingredientViolations([from.label, to.label], context).length) {
    return { state: "unresolved", reason: "restriction" } as const;
  }
  if (!Number.isFinite(amount.value) || amount.value <= 0 || !measuredUnit(amount.unit)) return { state: "unresolved", reason: "quantity" } as const;
  if (from.key === to.key) return { state: "same-identity" } as const;
  const onion = new Set(["red onion", "yellow onion"]);
  if (onion.has(from.key) && onion.has(to.key) && context.method === "stovetop-saute" &&
      context.availableEquipment?.includes("Stovetop") && Number.isFinite(context.minutesAvailable) && context.minutesAvailable >= 10 &&
      unitDefinition(amount.unit).dimension === "mass") {
    return { state: "potential", reason: "Confirm the same trimmed weight, then revalidate the recipe and all stock requirements." } as const;
  }
  return { state: "unresolved", reason: "compatibility" } as const;
}
