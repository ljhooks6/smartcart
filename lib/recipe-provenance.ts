import {createHash} from "node:crypto";
import {getSupabaseAdminClient} from "./supabase-admin";
import {cookingTimeLimitMinutes} from "./cooking-time";
import {mergeDietaryEntries} from "./dietary-safety";

type Ingredient={name:string;amount:string};
type Meal={name?:string;title?:string;servings?:number;prep_time_minutes?:number;ingredients:Ingredient[];recipeConstraints?:{diet:string;avoidIngredients:string;availableEquipment:string[];maximumMinutes:number}};
type Source={id:string;owner_key:string;user_id:string;status:string;created_at:string;updated_at:string;input:{diet:string;avoidIngredients?:string;householdSize:number;mealSourceMode?:string;availableEquipment?:string[];prepTime?:string};result:{meals?:Meal[];desserts?:Meal[];recipeReplacements?:Meal[]}};
export type RecipeReference={mealTitle:string;ingredients?:Ingredient[];servings?:number;generationPlanId?:string;pantryPlanId?:string;pantryOnly?:boolean;diet?:string;originalDietaryRestrictions?:string;avoidIngredients?:string;availableEquipment?:string[];maximumMinutes?:number};
export class RecipeProvenanceError extends Error{
  constructor(public code:string,public status:number,message:string){super(message);}
}
const missing=()=>new RecipeProvenanceError("RECIPE_PROVENANCE_UNAVAILABLE",410,"This meal's recent generation record is unavailable or expired. Saved content is unchanged. Generate a new verified plan before requesting new cooking instructions.");
const mismatch=()=>new RecipeProvenanceError("RECIPE_PROVENANCE_MISMATCH",409,"This recipe no longer matches its verified plan. Reopen the original saved meal or generate a new plan; no cooking request was sent.");
const clean=(v:string)=>v.normalize("NFC").trim().replace(/\s+/g," ");
export const recipeIngredientIdentity=(items:Ingredient[])=>JSON.stringify(items.map(i=>[clean(i.name),clean(i.amount)]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
export async function resolveRecipeProvenance(userId:string|null,request:RecipeReference){
  if(!userId)throw new RecipeProvenanceError("RECIPE_AUTH_REQUIRED",401,"Sign in to open your verified meal.");
  if(typeof request.mealTitle!=="string"||!request.ingredients?.length||request.ingredients.length>200||request.ingredients.some(i=>typeof i.name!=="string"||typeof i.amount!=="string")||(request.servings!==undefined&&(!Number.isInteger(request.servings)||request.servings<1)))throw mismatch();
  if(request.generationPlanId&&request.pantryPlanId&&request.generationPlanId!==request.pantryPlanId)throw mismatch();
  const id=request.generationPlanId??request.pantryPlanId;
  if(id&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw mismatch();
  let query=getSupabaseAdminClient().from("smartcart_generation_jobs").select("id,owner_key,user_id,status,created_at,updated_at,input,result")
    .eq("owner_key",`user:${userId}`).eq("user_id",userId).eq("status","completed").gte("created_at",new Date(Date.now()-30*86400000).toISOString());
  if(id)query=query.eq("id",id);
  const {data,error}=await query.order("created_at",{ascending:false}).limit(id?1:100).abortSignal(AbortSignal.timeout(10000));
  if(error)throw new RecipeProvenanceError("RECIPE_PROVENANCE_UNAVAILABLE",503,"Meal verification is temporarily unavailable. No cooking request was sent.");
  const matches:Array<{source:Source;meal:Meal}>=[];
  for(const source of (data??[]) as unknown as Source[]){
    // Defense in depth even when the service client/fixture returns bad rows.
    if(source.owner_key!==`user:${userId}`||source.user_id!==userId||source.status!=="completed"||!Number.isFinite(Date.parse(source.created_at))||Date.parse(source.created_at)<Date.now()-30*86400000)continue;
    for(const meal of [...(source.result?.meals??[]),...(source.result?.desserts??[]),...(source.result?.recipeReplacements??[])]){
      if(clean(meal.name??meal.title??"")!==clean(request.mealTitle))continue;
      if(!Array.isArray(meal.ingredients)||!meal.ingredients.length||meal.ingredients.some(i=>typeof i.name!=="string"||typeof i.amount!=="string"))continue;
      const servings=meal.servings??source.input.householdSize;
      if((request.servings!==undefined&&request.servings!==servings)||recipeIngredientIdentity(meal.ingredients)!==recipeIngredientIdentity(request.ingredients))continue;
      matches.push({source,meal});
    }
  }
  if(!matches.length)throw id&&data?.length?mismatch():missing();
  const modes=new Set(matches.map(m=>m.source.input.mealSourceMode==="pantry-only"));
  if(modes.size!==1)throw mismatch();
  // Legacy title/list lookup cannot choose between different original rules.
  // Require the explicit record ID when otherwise identical meals have changed
  // restrictions, equipment or preparation limits across generations.
  const contexts=new Set(matches.map(({source,meal})=>JSON.stringify([source.input,meal.recipeConstraints,meal.prep_time_minutes,meal.servings])));
  if(!id&&contexts.size!==1)throw mismatch();
  const {source,meal}=matches[0],pantryOnly=source.input.mealSourceMode==="pantry-only";
  if(request.pantryOnly!==undefined&&request.pantryOnly!==pantryOnly)throw mismatch();
  const diet=mergeDietaryEntries(mergeDietaryEntries(mergeDietaryEntries(request.diet??"",source.input.diet),meal.recipeConstraints?.diet),request.originalDietaryRestrictions);
  const avoidIngredients=[source.input.avoidIngredients,meal.recipeConstraints?.avoidIngredients,request.avoidIngredients].filter(Boolean).join(", ");
  const originalEquipment=meal.recipeConstraints?.availableEquipment??source.input.availableEquipment??["Oven","Stovetop","Microwave"];
  const availableEquipment=request.availableEquipment?originalEquipment.filter(e=>request.availableEquipment!.includes(e)):originalEquipment;
  const declared=typeof meal.prep_time_minutes==="number"&&Number.isFinite(meal.prep_time_minutes)&&meal.prep_time_minutes>0?meal.prep_time_minutes:240;
  const maximumMinutes=Math.min(cookingTimeLimitMinutes(source.input.prepTime)??240,declared,meal.recipeConstraints?.maximumMinutes??240,request.maximumMinutes??240);
  const bound={version:2,owner:userId,planId:source.id,pantryOnly,mealTitle:meal.name??meal.title!,ingredients:meal.ingredients,servings:meal.servings??source.input.householdSize,diet,avoidIngredients,availableEquipment,maximumMinutes};
  const binding=createHash("sha256").update(JSON.stringify(bound)).digest("hex");
  return {...bound,binding,source};
}

export async function persistOrdinaryReplacement(proof:Awaited<ReturnType<typeof resolveRecipeProvenance>>,meal:Meal){
  if(proof.pantryOnly)throw mismatch();
  const prior=proof.source.result.recipeReplacements??[];
  if(prior.length>=40)throw new RecipeProvenanceError("REPLACEMENT_LIMIT",409,"This plan's replacement history is full. Start a new verified plan.");
  const {data,error}=await getSupabaseAdminClient().from("smartcart_generation_jobs")
    .update({result:{...proof.source.result,recipeReplacements:[...prior,{...meal,recipeConstraints:{diet:proof.diet,avoidIngredients:proof.avoidIngredients,availableEquipment:proof.availableEquipment,maximumMinutes:proof.maximumMinutes}}]},updated_at:new Date().toISOString()} as never)
    .eq("id",proof.planId).eq("owner_key",`user:${proof.owner}`).eq("user_id",proof.owner).eq("status","completed").eq("updated_at",proof.source.updated_at).select("id").abortSignal(AbortSignal.timeout(10000));
  if(error||data?.length!==1)throw new RecipeProvenanceError("REPLACEMENT_NOT_SAVED",409,"The replacement could not be attached to its unchanged plan. Existing meals are preserved; no automatic provider retry was made.");
}
