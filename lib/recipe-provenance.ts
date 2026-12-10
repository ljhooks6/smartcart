import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { cookMethodIds } from "./cook-capability.ts";

export type RecipeSnapshot = {
  name: string;
  servings?: number;
  notes?: string;
  description?: string;
  ingredients?: readonly { name: string; amount: string }[];
};

const contexts = z.object({
  version: z.literal(1),
  id: z.string().uuid(),
  origin: z.enum(["generated", "replacement"]),
  mode: z.enum(["pantry-and-store", "pantry-only"]),
  cookMethod: z.enum(cookMethodIds).optional(),
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
  diet: z.string().max(18000),
  avoidIngredients: z.string().max(7000),
  equipment: z.array(z.string().max(100)).max(20),
  maximumMinutes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
}).strict();
type Context = z.infer<typeof contexts>;
type Constraints = Omit<Context, "version" | "id" | "snapshot">;
const idFormat = /^[a-zA-Z0-9_-]{1,24}$/;
const secretFormat = /^[a-f0-9]{64}$/i;
export const maxRecipeProofSize = 40000;

// The first key signs new records. Preserve previous verification keys for
// retained recipes. A dedicated secret avoids tying a recipe to DB key rotation.
function recipeKeys() {
  const keys = new Map<string, string>();
  const entries = process.env.MEALCADDIE_RECIPE_KEYS?.split(",") ?? [];
  if (entries.length > 12) return keys;
  for (const entry of entries) {
    const [id, key, extra] = entry.trim().split(":");
    if (extra !== undefined || !idFormat.test(id) || !secretFormat.test(key ?? "") || keys.has(id)) return new Map<string, string>();
    keys.set(id, key);
  }
  return keys;
}
export function recipeSigningAvailable() { return recipeKeys().size > 0; }

export function recipeSnapshotDigest(meal: RecipeSnapshot) {
  const trim = (text?: string) => text?.trim().normalize("NFC") ?? "";
  return createHash("sha256").update(JSON.stringify([
    trim(meal.name), meal.servings ?? null, trim(meal.description || meal.notes),
    (meal.ingredients ?? []).map(item => [trim(item.name), trim(item.amount)]),
  ])).digest("hex");
}

function authenticate(key: string, purpose: string, owner: string, id: string, payload: string) {
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(JSON.stringify(["mealcaddie", purpose, id, owner, payload])).digest();
}
function sign(owner: string, purpose: string, payload: string) {
  const current = recipeKeys().entries().next().value;
  if (!current) return;
  const [id, key] = current;
  return `${id}.${payload}.${authenticate(key, purpose, owner, id, payload).toString("base64url")}`;
}
function verify(owner: string, purpose: string, token: string) {
  const [id, payload, mac, extra] = token.split(".");
  if (extra !== undefined || !idFormat.test(id) || !/^[a-zA-Z0-9_-]+$/.test(payload ?? "") || !/^[a-zA-Z0-9_-]{43}$/.test(mac ?? "")) return null;
  const key = recipeKeys().get(id);
  if (!key) return null;
  const supplied = Buffer.from(mac, "base64url");
  const expected = authenticate(key, purpose, owner, id, payload);
  return supplied.toString("base64url") === mac && supplied.length === expected.length && timingSafeEqual(supplied, expected) ? payload : null;
}

export function issueRecipeProof(owner: string, meal: RecipeSnapshot, constraints: Constraints) {
  const context = contexts.parse({ ...constraints, version: 1, id: randomUUID(), snapshot: recipeSnapshotDigest(meal) });
  return sign(owner, "recipe-source-v1", Buffer.from(JSON.stringify(context)).toString("base64url"));
}

export function resolveRecipeProof(owner: string, proof: string, meal: RecipeSnapshot) {
  if (proof.length > maxRecipeProofSize) return null;
  const payload = verify(owner, "recipe-source-v1", proof);
  if (!payload) return null;
  try {
    const result = contexts.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString()));
    return result.success && result.data.snapshot === recipeSnapshotDigest(meal) ? result.data : null;
  } catch { return null; }
}

export type CachedInstructions = { title: string; prep_time_minutes: number; ingredients: string[]; steps: string[]; guided?: { method: string; prepMinutes: number; cookMinutes: number; stageTitles: string[] } };
export function recipeCacheDigest(proof: string, restrictions: unknown, recipe: CachedInstructions) {
  const guided = recipe.guided && [recipe.guided.method, recipe.guided.prepMinutes, recipe.guided.cookMinutes, recipe.guided.stageTitles];
  return createHash("sha256").update(JSON.stringify([proof, restrictions, recipe.title, recipe.prep_time_minutes, recipe.ingredients, recipe.steps, ...(guided ? [guided] : [])])).digest("base64url");
}
export function issueInstructionProof(owner: string, digest: string) { return sign(owner, "recipe-instructions-v1", digest); }
export function verifyInstructionProof(owner: string, digest: string, proof: string) { return verify(owner, "recipe-instructions-v1", proof) === digest; }
export function issueCookingAuthorization(owner:string, digest:string) { return sign(owner,"cooking-session-v1",digest); }
export function verifyCookingAuthorization(owner:string,digest:string,proof:string) { return verify(owner,"cooking-session-v1",proof)===digest; }
