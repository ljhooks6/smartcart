import { productAccessForUser, productGateEnabled } from "./product-access";
import { agreementsForUser } from "./legal-agreements";
import { claimGenerationJob, finishGenerationJob } from "./generation-jobs";
import { generateMealPlan } from "./meal-generation";
import { loadFeaturePlan } from "./beta-feature-membership";
import { operationAllowed } from "./beta-onboarding-domain";
import { recordPlanEngagement } from "./beta-plan-engagement";
import { recentGenerationMeals } from "./generation-meal-history";
import {currentHouseholdForUser, householdBoundary,assertHouseholdUnchanged} from "./household-restrictions-server";
import { issueRecipeProof, recipeSigningAvailable, type RecipeSnapshot } from "./recipe-provenance";
import { cookingTimeLimitMinutes } from "./cooking-time";
import type { CookMethodId } from "./cook-capability";

export class GenerationBusyError extends Error {
  constructor(public afterSeconds = 30) { super("Planning capacity is busy."); }
}
export async function processGenerationJob(id: string) {
  const claim = await claimGenerationJob(id);
  if (claim.code === "busy") throw new GenerationBusyError(claim.retryAfter || 30);
  if (!claim.job) return;
  const job = claim.job;
  const usage: unknown[] = [];
  let plan: "free" | "plus" = "free";
  try {
    if (job.input.mealSourceMode === "pantry-only" && !recipeSigningAvailable()) {
      await finishGenerationJob(job, "failed", null, "Pantry Only verification is temporarily unavailable. Your unused allowance has been released.", []);
      return;
    }
    if (!(await productAccessForUser(job.user_id)).allowed) { await finishGenerationJob(job,"failed",null,"Your product access ended before planning started. Your unused allowance has been released.",[]);return; }
    if (job.user_id) {
      plan = await loadFeaturePlan(job.user_id);
    }
    if (!operationAllowed(job.plan, plan)) {
      // Failed jobs are excluded from quota usage by the existing reservation RPC.
      await finishGenerationJob(job, "failed", null, "Your Plus access changed before planning started. Start a new plan with your current access. Your unused allowance has been released.", []);
      return;
    }
    if (!await agreementsForUser(job.user_id)) { await finishGenerationJob(job, "failed", null, "Review current agreements before starting new planning. Your unused allowance has been released.", []); return; }
    const household = await currentHouseholdForUser(job.user_id);
    const householdFailure = householdBoundary(job.input, household, true);
    if (householdFailure) { const failure=await householdFailure.json();await finishGenerationJob(job,"failed",null,failure.error,[]);return; }
    // Read history after claiming and authorizing work. Keep it out of the
    // reservation input/hash so replays retain the existing idempotency contract.
    const varietyContext = await recentGenerationMeals(job);
    const response = await generateMealPlan(job.input, plan, details => usage.push(details), varietyContext,()=>assertHouseholdUnchanged(job.user_id,job.input,household.revision),true);
    const result = await response.json();
    if (response.ok) {
      const latestHousehold=await currentHouseholdForUser(job.user_id);
      if (latestHousehold.revision !== household.revision || householdBoundary(job.input,latestHousehold)) { await finishGenerationJob(job,"failed",null,"Your kitchen settings changed during planning. The result was withheld; existing saved content is unchanged. Review your current settings before starting another plan.",usage);return; }
      if (productGateEnabled() && (!(await productAccessForUser(job.user_id)).allowed || (job.user_id && !operationAllowed(job.plan,await loadFeaturePlan(job.user_id))))) { await finishGenerationJob(job,"failed",null,"Your access changed during planning. The result was withheld; existing saved content is unchanged.",usage);return; }
      if (recipeSigningAvailable()) {
        const bind = (dish: RecipeSnapshot & { title?: string; prep_time_minutes?: number; cookMethod?: CookMethodId }) => {
          const meal = { ...dish, name: dish.name ?? dish.title!, servings: dish.servings ?? job.input.householdSize };
          const mode = job.input.mealSourceMode ?? "pantry-and-store";
          return {
            ...dish, servings: meal.servings, recipeMode: mode,
            ...(mode === "pantry-only" ? { pantryBatchId: job.id } : {}),
            recipeProof: issueRecipeProof(job.owner_key, meal, {
              origin: "generated", mode, diet: job.input.diet, avoidIngredients: job.input.avoidIngredients ?? "",
              cookMethod: mode === "pantry-only" ? dish.cookMethod : undefined,
              equipment: job.input.availableEquipment,
              maximumMinutes: cookingTimeLimitMinutes(job.input.prepTime),
            }),
          };
        };
        result.meals = result.meals.map(bind);
        result.desserts = result.desserts.map(bind);
      }
      await finishGenerationJob(job, "completed", result, null, usage);
      if (job.user_id) await recordPlanEngagement(job.user_id, job.id);
      console.info("Meal planning completed", { jobId: job.id, plan, providerCalls: usage.length });
      return;
    }
    // Only retry definite temporary rejections before any successful provider response.
    if (result.retryable && usage.length === 0 && job.attempts < 3) {
      const retrySeconds = Math.max(30, Number(response.headers.get("Retry-After")) || 30);
      await finishGenerationJob(job, "queued", null, "MealCaddie is busy. Your plan is waiting for another attempt.", usage, retrySeconds);
      throw new GenerationBusyError(retrySeconds);
    }
    await finishGenerationJob(job, "failed", null, result.error || "We couldn't finish this plan. Please try a new plan.", usage);
  } catch (error) {
    if (error instanceof GenerationBusyError) throw error;
    await finishGenerationJob(job, "failed", null, "We couldn't finish this plan. Please try a new plan.", usage);
    // If saving fails too, throw so delivery retries; the running lease prevents another AI call.
  }
}
