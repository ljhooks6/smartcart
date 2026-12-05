import { needsMeasuredForm } from "./ingredient-identity.ts";
import { measuredUnit, parseIngredient, parseQuantity } from "./ingredient-quantity.ts";
import { availablePantryNames, pantryMatchKey, type PantryAvailabilityInput } from "./pantry-availability.ts";
import type { PantryEntry } from "./pantry.ts";
import { StockLedger } from "./stock-allocation.ts";

export type PantryPlanInput = PantryAvailabilityInput & { pantryInventory?: PantryEntry[] };
export const pantryQuantityMessage = "Pantry Only needs measured on-hand amounts. Enter quantities and compatible units in Pantry. For rice and legumes, identify the exact dry, cooked or canned/drained form. You can also choose Pantry + store pickup.";

export function measuredPantry(input: PantryPlanInput) {
  const wanted = new Set(availablePantryNames(input).map(pantryMatchKey));
  return (input.pantryInventory ?? []).filter(entry => wanted.has(pantryMatchKey(entry.name)) && entry.status !== "restock" &&
    !needsMeasuredForm(entry.name) && measuredUnit(entry.unit ?? "") && typeof entry.quantity === "number" &&
    Number.isFinite(entry.quantity) && entry.quantity > 0 && entry.quantity <= 1000000);
}

type Dish = { ingredients: { name: string; amount: string }[] };

// Dinners first, then treats, in returned order. A dinner must fit in its entirety.
export function fitPantryPlan<M extends Dish, D extends Dish>(meals: M[], desserts: D[], input: PantryPlanInput) {
  const selectable = measuredPantry(input);
  const available = new Set(selectable.map(entry => pantryMatchKey(entry.name)));
  // Preserve conflicting/zero measurements for the same selected identity.
  const stock = new StockLedger((input.pantryInventory ?? []).filter(entry => available.has(pantryMatchKey(entry.name))));
  const rejections: { ingredient: string; code: string }[] = [];
  function accept(dish: Dish) {
    return stock.tryDish(trial => {
      for (const item of dish.ingredients) {
        const [parsed, extra] = parseIngredient(item.name, item.amount);
        const required = parsed && parseQuantity(parsed.amount);
        if (!parsed || extra || parsed.reviewRequired || !required || !measuredUnit(required.unit) || required.value <= 0) {
          rejections.push({ ingredient: item.name, code: "measurement" });
          return false;
        }
        // Water must be listed and measured. It is the only non-pantry ingredient.
        if (pantryMatchKey(item.name) === "water" && ["cup", "tsp", "tbsp", "ml", "l", "fl oz"].includes(required.unit)) continue;
        const result = trial.allocate(item.name, required, true);
        if (result.state !== "covered") {
          rejections.push({ ingredient: item.name, code: result.reason ?? result.state });
          return false;
        }
      }
      return true;
    });
  }
  const accepted = meals.filter(accept);
  return { meals: accepted, desserts: accepted.length ? desserts.filter(accept) : [], rejections };
}
