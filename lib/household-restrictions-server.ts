import {getSupabaseAdminClient} from "./supabase-admin";
import {effectiveHouseholdDiet, inspectHousehold, unreadableHousehold, type HouseholdSnapshot} from "./household-continuity";
import {foodSafetyResponse} from "./food-safety-response";
import {NextResponse} from "next/server";
import {HouseholdChangedError} from "./household-error";
export {HouseholdChangedError,householdChangedResponse} from "./household-error";

export class HouseholdReadError extends Error {}
export async function assertHouseholdUnchanged(userId:string|null,input:{diet?:string;avoidIngredients?:string},revision:string){
  let current:HouseholdSnapshot;
  try{current=await currentHouseholdForUser(userId);}catch{throw new HouseholdChangedError(503,"HOUSEHOLD_SETTINGS_UNAVAILABLE","Current kitchen settings could not be checked. No additional provider request was sent.");}
  const failed=householdBoundary(input,current);
  if(failed){const body=await failed.json();throw new HouseholdChangedError(failed.status,body.code,body.error);}
  if(current.revision!==revision)throw new HouseholdChangedError(409,"HOUSEHOLD_SETTINGS_CHANGED","Your kitchen settings changed. Review them before continuing; no additional provider request was sent.");
}
export async function currentHouseholdForUser(userId:string|null):Promise<HouseholdSnapshot> {
  if (!userId) return inspectHousehold();
  // Fresh Auth lookup, never a JWT claim/client JSON/user-supplied ID. Preferences
  // are user-controlled data, not membership/authorization claims.
  try {
    let timer:ReturnType<typeof setTimeout>|undefined;
    const result=await Promise.race([
      getSupabaseAdminClient().auth.admin.getUserById(userId),
      new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new HouseholdReadError()),10000);}),
    ]).finally(()=>{if(timer)clearTimeout(timer);});
    const {data,error}=result;
    if (error || !data.user || data.user.id !== userId || data.user.is_anonymous) throw new HouseholdReadError();
    return inspectHousehold(data.user.user_metadata);
  } catch { throw new HouseholdReadError("Current kitchen settings are temporarily unavailable. No new generation request was sent."); }
}
export function householdBoundary(input:{diet?:string;avoidIngredients?:string;householdRevision?:string}, snapshot:HouseholdSnapshot, checkRevision=false) {
  if (snapshot.malformed) return NextResponse.json({code:"HOUSEHOLD_SETTINGS_UNREADABLE",error:unreadableHousehold,retryable:false},{status:422});
  const effective = {...input,diet:effectiveHouseholdDiet(input.diet ?? "",snapshot)};
  const safety = foodSafetyResponse(effective,true); if (safety) return safety;
  if (checkRevision && (snapshot.present || input.householdRevision !== undefined) && input.householdRevision !== snapshot.revision) return NextResponse.json({code:"HOUSEHOLD_SETTINGS_CHANGED",error:"Your kitchen preferences changed. Reopen Review to check your current settings before generating. No new allowance was used.",retryable:false},{status:409});
  return null;
}
export async function householdRequestCheck(userId:string|null, input:{diet?:string;avoidIngredients?:string;householdRevision?:string}, checkRevision=false) {
  try { const snapshot=await currentHouseholdForUser(userId);return {snapshot,response:householdBoundary(input,snapshot,checkRevision)}; }
  catch { return {snapshot:null,response:NextResponse.json({code:"HOUSEHOLD_SETTINGS_UNAVAILABLE",error:"Your current kitchen settings could not be checked. Please retry later; no new request was sent.",retryable:false},{status:503})}; }
}
