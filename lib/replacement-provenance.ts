import { z } from "zod";
import { cookingTimeLimitMinutes } from "./cooking-time";
import { allergySafetyMessage } from "./allergy-safety";
import { foodSafetyResponse } from "./food-safety-response";
import { mergeRecipeDiets } from "./recipe-ingredients";
import { generationIdentity } from "./generation-identity";
import { issueRecipeProof, maxRecipeProofSize, recipeSigningAvailable, resolveRecipeProof, type RecipeSnapshot } from "./recipe-provenance";

const originalRecipeSchema = z.object({
  mealTitle: z.string().min(1).max(1000), mealNotes: z.string().max(10000).optional(),
  servings: z.number().int().positive().max(50).optional(),
  ingredients: z.array(z.object({name:z.string().max(1000), amount:z.string().max(1000)})).max(200).optional(),
  recipeMode: z.enum(["pantry-and-store", "pantry-only"]).optional(),
  recipeProof: z.string().min(1).max(maxRecipeProofSize).optional(),
  originalDietaryRestrictions: z.string().max(6000).optional(),
});

type ReplacementPreferences = { diet?: string; avoidIngredients?: string; availableEquipment?: string[]; prepTime?: string; householdSize?: number; mealSourceMode?: string };
export async function replacementSource(request: Request, userId: string | null, ref: unknown, title: string, preferences: ReplacementPreferences) {
  const candidate = originalRecipeSchema.optional().safeParse(ref);
  const invalid = { status: 409, code: "RECIPE_SOURCE_UNVERIFIED", error: "Reopen the original meal before replacing it. Your existing meal was kept." } as const;
  if (!candidate.success) return invalid;
  const original = candidate.data;
  if (original && original.mealTitle.trim() !== title.trim()) return invalid;
  let owner = userId ? `user:${userId}` : "";
  if (!owner && (original?.recipeProof || recipeSigningAvailable())) {
    const identity = await generationIdentity(request);
    if ("status" in identity) return {status: identity.status, code: "RECIPE_OWNER_UNAVAILABLE", error: identity.error};
    owner = identity.owner;
  }
  const proof = original?.recipeProof ? resolveRecipeProof(owner, original.recipeProof, {
    name: original.mealTitle, notes: original.mealNotes, servings: original.servings, ingredients: original.ingredients,
  }) : null;
  if ((original?.recipeProof || original?.recipeMode) && (!proof || original.recipeMode && original.recipeMode !== proof.mode)) return invalid;
  // A single replacement cannot allocate the entire week fairly. Keep the old
  // confirmed meal and direct the user to a measured full-plan regeneration.
  if (proof?.mode === "pantry-only" || preferences.mealSourceMode === "pantry-only") return {
    status: 422, code: "PANTRY_REPLACEMENT_REQUIRES_PLAN",
    error: "To replace a Pantry Only meal, update your measured pantry and generate a new plan. This keeps all meals within the same stock. Your existing meal was kept.",
  } as const;
  const avoidIngredients = [...new Set([proof?.avoidIngredients, preferences.avoidIngredients].filter(Boolean))].join(", ");
  const diets = [preferences.diet, original?.originalDietaryRestrictions, proof?.diet];
  if (diets.some(diet => diet && foodSafetyResponse({diet,avoidIngredients},true))) {
    return { status: 422, code: "REPLACEMENT_RESTRICTIONS_UNVERIFIED", error: allergySafetyMessage } as const;
  }
  const diet = mergeRecipeDiets(...diets);
  const availableEquipment = proof ? proof.equipment.filter(item => !preferences.availableEquipment || preferences.availableEquipment.includes(item)) : preferences.availableEquipment;
  const limits = [proof?.maximumMinutes, cookingTimeLimitMinutes(preferences.prepTime)].filter((value): value is number => !!value);
  const maximumMinutes = limits.length ? Math.min(...limits) : null;
  const servings = proof ? original?.servings ?? 2 : preferences.householdSize ?? original?.servings ?? 2;
  return { diet, avoidIngredients, availableEquipment, maximumMinutes, servings,
    issue(meal: RecipeSnapshot) {
      if (!owner || !recipeSigningAvailable()) return {};
      // Distinct immutable version, with no mutation to the original or a job.
      return { recipeMode: "pantry-and-store" as const, recipeProof: issueRecipeProof(owner, meal, {
        origin: "replacement", mode: "pantry-and-store", diet, avoidIngredients,
        equipment: availableEquipment ?? ["Oven", "Stovetop", "Microwave"], maximumMinutes,
      }) };
    },
  };
}
