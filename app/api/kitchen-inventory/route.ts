import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ingredientViolations } from "@/lib/ai-food-constraints";
import { sameOrigin } from "@/lib/beta-onboarding-domain";
import { cookCapability, legacyPantryCookMethod } from "@/lib/cook-capability";
import { foodSafetyResponse } from "@/lib/food-safety-response";
import { effectiveHouseholdDiet } from "@/lib/household-continuity";
import { householdRequestCheck } from "@/lib/household-restrictions-server";
import { InventoryError, prepareInventoryOperation, type InventoryReceipt, type InventoryState } from "@/lib/inventory-transactions";
import { cookingReferenceSchema, kitchenCommandSchema, kitchenRecipeSchema, type CookingReference } from "@/lib/kitchen-command-schema";
import { leftoverStorageHold, portionBalance, type KitchenRecipe, type PreparedBatch } from "@/lib/kitchen-transactions";
import { requireAgreements } from "@/lib/legal-agreements";
import { requireProductAccess } from "@/lib/product-access";
import { mergeRecipeDiets } from "@/lib/recipe-ingredients";
import { issueCookingAuthorization, recipeSnapshotDigest, resolveRecipeProof, verifyCookingAuthorization } from "@/lib/recipe-provenance";
import { getRequestMembership } from "@/lib/server-membership";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

const bodySchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("prepare"),session:z.string().uuid(),reference:cookingReferenceSchema}).strict(),
  z.object({action:z.literal("commit"),command:kitchenCommandSchema,token:z.string().max(160).optional()}).strict(),
  z.object({action:z.literal("check-batch"),batch:z.object({
    id:z.string().uuid(),name:z.string().max(180),recipeVersion:z.string().max(100),verified:z.boolean(),
    ingredients:z.array(z.string().max(180)).min(1).max(50),originalDiet:z.string().max(18000),avoid:z.string().max(7000),
    prepared:z.number().int().positive().max(100),initialStored:z.number().int().positive().max(100),remaining:z.number().int().min(0).max(100),
    preparedAt:z.string().datetime({offset:true}),storage:z.enum(["refrigerated","frozen","unknown"]),promptlyStored:z.boolean(),
  }).strict()}).strict(),
]);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const reject=(error:string,status=422)=>reply({code:status===409?"stale":"invalid",error},status);
const db=()=>getSupabaseAdminClient() as SupabaseClient;
const authority=(session:string,recipe:KitchenRecipe)=>createHash("sha256").update(JSON.stringify([session,kitchenRecipeSchema.parse(recipe)])).digest("base64url");
type Cloud = InventoryState & {receipt?: InventoryReceipt};
const read=(owner:string,id:string)=>db().rpc("mealcaddie_kitchen_inventory",{p_owner:owner,p_operation:id});

async function savedOccurrence(owner:string, occurrence:string) {
  const {data,error}=await db().from("weekly_menus").select("id,recipe_data").eq("user_id",owner).eq("status","active_week");
  if(error || !data) throw new Error("Could not check the saved week.");
  const matches=data.filter(row=>String(row.recipe_data?.occurrenceId ?? row.id)===occurrence);
  return matches.length===1 ? matches[0].recipe_data as Record<string,unknown> : null;
}

async function savedVaultRecipe(owner:string, id:string) {
  const {data,error}=await db().from("archived_meals").select("name,ingredients,recipe_data").eq("user_id",owner).eq("id",id).maybeSingle();
  if(error) throw new Error("Could not check the saved recipe.");
  return data ? {name:data.name,ingredients:data.ingredients,...data.recipe_data} as Record<string,unknown> : null;
}

async function checkFood(owner:string,diet:string,avoid:string,ingredients:string[]) {
  const boundary=await householdRequestCheck(owner,{diet,avoidIngredients:avoid});
  if (boundary.response) return boundary.response;
  const effective=effectiveHouseholdDiet(diet,boundary.snapshot!);
  if(ingredientViolations(ingredients,{diet:effective,avoidIngredients:avoid}).length)
    return reject("This food conflicts with current kitchen preferences. Review it before using it.");
  return foodSafetyResponse({diet:effective,avoidIngredients:avoid},true);
}

function referenceDigest(ref:CookingReference) {
  return recipeSnapshotDigest({name:ref.mealTitle,notes:ref.mealNotes,ingredients:ref.ingredients,servings:ref.servings});
}

function savedDigest(row:Record<string,unknown>) {
  return recipeSnapshotDigest({name:String(row.name ?? row.title ?? ""),description: typeof row.description==="string"?row.description:undefined,
    notes:typeof row.notes==="string"?row.notes:undefined,servings:typeof row.servings==="number"?row.servings:undefined,
    ingredients:Array.isArray(row.ingredients)?row.ingredients:[]});
}

function sameRecipe(owner:string, recipe:KitchenRecipe, row:Record<string,unknown>) {
  const ingredients=Array.isArray(row.ingredients)?row.ingredients:[];
  const snapshot={name:String(row.name??row.title??""),notes:typeof row.notes==="string"?row.notes:undefined,
    description:typeof row.description==="string"?row.description:undefined,servings:Number(row.servings),ingredients};
  if (typeof row.recipeProof==="string") return recipe.verified && resolveRecipeProof(`user:${owner}`,row.recipeProof,snapshot)?.id===recipe.version;
  return !recipe.verified && recipeSnapshotDigest(snapshot)===recipe.version;
}

async function prepare(owner:string,session:string,ref:CookingReference) {
  const snapshot={name:ref.mealTitle,notes:ref.mealNotes,ingredients:ref.ingredients,servings:ref.servings};
  const proof=ref.recipeProof ? resolveRecipeProof(`user:${owner}`,ref.recipeProof,snapshot) : null;
  if ((ref.recipeProof || ref.recipeMode) && (!proof || ref.recipeMode && ref.recipeMode!==proof.mode))
    return reject("This recipe could not be matched to its verified source.",409);
  const saved=ref.occurrence ? await savedOccurrence(owner,ref.occurrence)
    : ref.vaultId && !proof ? await savedVaultRecipe(owner,ref.vaultId) : null;
  if (ref.occurrence && (!saved || savedDigest(saved)!==referenceDigest(ref) || (saved.recipeProof ?? undefined)!==ref.recipeProof))
    return reject("Save the current Week, then reopen this scheduled meal before recording it.",409);
  if (!ref.occurrence && !proof && (!saved || saved.recipeProof || saved.recipeMode || savedDigest(saved)!==referenceDigest(ref)))
    return reject("Open a signed recipe or a matching saved Vault recipe before recording this batch.",409);
  if(proof?.mode==="pantry-only"){
    const capability=cookCapability({method:proof.cookMethod??legacyPantryCookMethod(ref.mealTitle),ingredients:ref.ingredients,servings:ref.servings,
      equipment:proof.equipment,maximumMinutes:proof.maximumMinutes??240});
    if(!capability.ready)return reject(capability.detail);
  }
  const diet=mergeRecipeDiets(proof?.diet,ref.originalDietaryRestrictions,typeof saved?.dietaryRestrictions==="string" ? saved.dietaryRestrictions : undefined);
  const recipe:KitchenRecipe={version:proof?.id??referenceDigest(ref),name:ref.mealTitle,ingredients:ref.ingredients,servings:ref.servings,
    verified:Boolean(proof),pantryOnly:proof?.mode==="pantry-only",originalDiet:diet,avoid:proof?.avoidIngredients??"",
    ...(ref.occurrence ? {occurrence:ref.occurrence} : {})};
  const failed=await checkFood(owner,diet,recipe.avoid,recipe.ingredients.map(i=>i.name)); if(failed)return failed;
  const token=issueCookingAuthorization(`user:${owner}`,authority(session,recipe));
  return token ? reply({recipe,token}) : reject("Cooking records are waiting for recipe verification configuration.",503);
}

function storageError(code?:string) {
  if(code==="MC001")return reply({code:"maintenance",error:"Cooking updates are paused. Keep this confirmation to recover or retry after maintenance."},503);
  if (code==="40001"||code==="23505") return reject("Stock or the cooking session changed. Reopen the latest Pantry and review the receipt.",409);
  if (["PGRST202","42883"].includes(code??"")) return reply({code:"unavailable",error:"Cooking records are waiting for the inventory update."},503);
  if (code==="42501") return reject("Cloud Kitchen inventory requires eligible Plus access.",403);
  if (["22023","23514","P0002","P0003"].includes(code??"")) return reject("The confirmed measurements or portions could not be applied.");
  return reply({code:"uncertain",error:"The result could not be confirmed. Recover the same cooking record before retrying."},503);
}

export async function POST(request:Request) {
  if(!request.headers.get("origin")||!sameOrigin(request)) return reject("Use MealCaddie on this website.",403);
  const product=await requireProductAccess(request);if(product)return product;
  const agreements=await requireAgreements(request);if(agreements)return agreements;
  const membership=await getRequestMembership(request);
  if("status" in membership)return reject(membership.error,membership.status);
  const owner=membership.userId;
  if(!owner)return reject("Sign in to keep cooking records.",401);
  let raw:unknown;
  try{const body=await request.text();if(body.length>120_000)return reject("The cooking review is too large.",413);raw=JSON.parse(body);}
  catch{return reject("Check the cooking review before submitting.",400);}
  const parsed=bodySchema.safeParse(raw);
  if(!parsed.success)return reject("Check the recipe, quantities and portions.");
  const input=parsed.data;
  try {
    if(input.action==="prepare")return await prepare(owner,input.session,input.reference);
    if(input.action==="check-batch"){
      const cloud=membership.plan==="plus" ? await read(owner,input.batch.id) : null;
      if(cloud?.error)return storageError(cloud.error.code);
      const batch=cloud ? (cloud.data as Cloud|null)?.kitchen?.batches.find(item=>item.id===input.batch.id) : input.batch;
      if(!batch)return reject("This prepared batch could not be found.",409);
      const hold=leftoverStorageHold(batch);
      if(hold)return reject(hold);
      const failed=await checkFood(owner,batch.originalDiet,batch.avoid,batch.ingredients);
      return failed ?? reply({checked:true});
    }
    const command=input.command;
    const durable=membership.plan==="plus";
    let state:Cloud|null=null;
    if(durable) {
      const result=await read(owner,command.id);
      if(result.error)return storageError(result.error.code);
      state=result.data as Cloud;
      if(!state)return storageError();
    }
    let changes:InventoryReceipt["changes"]=[];
    let batch:InventoryReceipt["batch"];
    let weekSource:Record<string,unknown>|null=null;
    if (!state?.receipt) {
      if(command.kind==="cook"){
        if(!input.token||!verifyCookingAuthorization(`user:${owner}`,authority(command.session,command.recipe),input.token))
          return reject("Open the original recipe and start a verified cooking review.",409);
        portionBalance(command.yield);
        if(command.recipe.occurrence){
          weekSource=await savedOccurrence(owner,command.recipe.occurrence);
          if(!weekSource || !sameRecipe(owner,command.recipe,weekSource))return reject("The saved meal changed. Reopen the current recipe.",409);
        }
        const failed=await checkFood(owner,command.recipe.originalDiet,command.recipe.avoid,command.recipe.ingredients.map(i=>i.name)); if(failed)return failed;
      } else if(!durable) {
        return reject("Use the prepared batch on this device.",403);
      } else if(command.action==="eat"){
        const found:PreparedBatch|undefined=state?.kitchen?.batches.find(item=>item.id===command.batch);
        if(!found)return reject("This prepared batch could not be found.",409);
        const failed=await checkFood(owner,found.originalDiet,found.avoid,found.ingredients);if(failed)return failed;
      }
      if(!state)return reply({checked:true});
      const result=prepareInventoryOperation(state,command,new Date().toISOString());
      changes=result.receipt.changes;batch=result.receipt.batch;
    }
    const committed=await db().rpc("mealcaddie_commit_kitchen",{p_owner:owner,p_command:command,p_changes:changes,p_batch:batch??null,p_week_source:weekSource});
    return committed.error ? storageError(committed.error.code) : reply(committed.data);
  } catch(error) {
    return error instanceof InventoryError ? reject(error.message,error.code==="invalid"?422:409) : storageError();
  }
}
