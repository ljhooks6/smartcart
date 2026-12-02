// Disposable lab only: persist the accepted six-dinner replay through the real
// reservation/claim/finish RPCs, without generating another plan or contacting AI.
import {randomUUID,createHash} from 'node:crypto';
import {loader} from './load-ts.mjs';
import {input,clarifiedSix,stew} from '../fixtures/confirmed-stew.mjs';
export async function seedCookReplay(lab){
 const load=loader(),fit=load('lib/pantry-plan-quantities.ts').fitPantryPlan(clarifiedSix.meals,[],input);
 if(fit.omitted.length||fit.meals.length!==6||load('lib/food-safety-response.ts').foodSafetyResponse(input,true))throw Error('REPLAY_VALIDATION_FAILED');
 const person=lab.people.find(p=>p.key==='free'),owner='user:'+person.id;
 const created=await lab.admin.rpc('smartcart_create_generation_job',{p_owner:owner,p_quota:owner,p_user:person.id,p_request:randomUUID(),p_hash:createHash('sha256').update(JSON.stringify(input)).digest('hex'),p_input:input,p_plan:'free',p_limit:5,p_seconds:120});
 if(created.data?.reused||!created.data?.job?.id)throw Error('REPLAY_RESERVATION_FAILED');
 const claimed=await lab.admin.rpc('smartcart_claim_generation_job',{p_id:created.data.job.id});
 if(!claimed.data?.job||claimed.data.job.status!=='running')throw Error('REPLAY_CLAIM_FAILED');
 const {id,attempts}=claimed.data.job;
 await lab.admin.rpc('smartcart_finish_generation_job',{p_id:id,p_attempt:attempts,p_status:'completed',p_result:{...clarifiedSix,estimated_total_cost:0,restock_items:[]},p_error:null,p_usage:[],p_retry_seconds:0});
 const {rows}=await lab.db.query('select id,status,created_at,result from smartcart_generation_jobs where id=$1 and owner_key=$2 and user_id=$3',[id,owner,person.id]);
 if(rows[0]?.status!=='completed')throw Error('REPLAY_PERSISTENCE_FAILED');
 return {row:rows[0],selected:{...stew,user_id:person.id,day:'Monday',notes:stew.notes??'',dietaryRestrictions:input.diet,pantryOnly:true,generationPlanId:id,pantryPlanId:id,pantrySnapshotAt:rows[0].created_at,pantryTimeLimit:60}};
}
