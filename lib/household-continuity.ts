import {emptyHousehold, householdPlanDefaults, householdPreferences, type HouseholdPreferences} from "./account-experience";
import {mergeDietaryEntries, readDiet, writeDiet} from "./dietary-safety";

export type HouseholdSnapshot = {preferences: HouseholdPreferences; revision: string; malformed: boolean; present: boolean};
// Exact, content-derived change tag, NOT an authorization token or monotonic DB
// version. Never log this tag: it contains the owner's settings. No new DB field.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export function inspectHousehold(metadata?: Record<string,unknown>): HouseholdSnapshot {
  const raw = metadata?.mealcaddie_household_v1;
  const present = raw !== undefined && raw !== null;
  const parsed = householdPreferences.safeParse(raw);
  const preferences = parsed.success ? parsed.data : emptyHousehold();
  return {preferences, present, malformed: present && !parsed.success, revision: canonical(present ? parsed.success ? parsed.data : raw : null)};
}
export const unreadableHousehold = "Saved kitchen settings could not be read. Review them in Edit kitchen preferences before generating. The original saved data has not been removed.";
export function effectiveHouseholdDiet(weekly: string, snapshot: HouseholdSnapshot) {
  if (snapshot.malformed) return mergeDietaryEntries(weekly, unreadableHousehold);
  const restrictions = snapshot.preferences.restrictions;
  if (!restrictions.trim()) return weekly;
  return mergeDietaryEntries(weekly, writeDiet("", {allergies:[],preferences:[],customAllergies:restrictions,intolerances:"",medical:""}));
}
export type PlanningPreferences = {diet:string; budget:string; householdSize:string; prepTime:string; availableEquipment:string[]; avoidIngredients:string};
export type HouseholdBasis = HouseholdPreferences;
export const weeklyPreferenceFields = ["budget","householdSize","prepTime","availableEquipment","diet","avoidIngredients"] as const;
// Household restrictions are applied separately at display/request time. They
// are never written into the weekly diet, so a reviewed household change can
// remove its own restriction without erasing a separate weekly restriction.
export function weeklyHouseholdDefaults(preferences: HouseholdPreferences) {
  return {...householdPlanDefaults(preferences), diet: preferences.diet};
}
export function reconcileHousehold<T extends PlanningPreferences>(form:T, snapshot:HouseholdSnapshot, basis?:HouseholdBasis, overrides:readonly string[] = []) {
  const next = {...form};
  if(typeof form.diet!=="string")next.diet="Unreadable saved weekly dietary settings. Review the original saved entry before generating.";
  if (snapshot.malformed) return next;
  const defaults = weeklyHouseholdDefaults(snapshot.preferences);
  const parsedBasis=householdPreferences.safeParse(basis);
  const previous = parsedBasis.success ? weeklyHouseholdDefaults(parsedBasis.data) : undefined;
  const explicit=Array.isArray(overrides)?overrides:[];
  for (const key of weeklyPreferenceFields) {
    const equal = (a:unknown,b:unknown) => canonical(a) === canonical(b);
    const inherited = previous && !explicit.includes(key) && equal(form[key], previous[key]);
    const empty = form[key] === "" || (Array.isArray(form[key]) && form[key].length === 0);
    // Legacy drafts have no reliable change history. Preserve their meaningful
    // answers; only fill blanks. Never infer a deliberate override from value.
    if (inherited || (!basis && empty)) Object.assign(next, {[key]:defaults[key]});
  }
  // A legacy draft that contains dietary text is never silently rewritten.
  if (typeof form.diet==="string"&&readDiet(form.diet).malformed) next.diet = form.diet;
  return next;
}
