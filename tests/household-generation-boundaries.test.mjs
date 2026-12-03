import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loader,withEnv} from './helpers/load-ts.mjs';
const baseLoad=loader(),{householdPreferences}=baseLoad('lib/account-experience.ts'),{inspectHousehold}=baseLoad('lib/household-continuity.ts');
const prefs=extra=>householdPreferences.parse({complete:true,householdSize:2,budget:75,availableEquipment:['Stovetop'],...extra});
const input={budget:75,diet:'No preference',householdSize:2,combinedPantryItems:'Carrots',availableEquipment:['Stovetop'],prepTime:'Under 1 hour'};
const env={OPENAI_API_KEY:'mock-only',BETA_PILOT_MODE:undefined,DIETARY_CANDIDATE_ENABLED:undefined};
function fixture(){
 let raw=prefs({}),authError=false,providerCalls=0,reservations=0,dispatches=0;
 const owner='synthetic-owner',id=randomUUID(),finished=[],reads=[];
 const job={id,user_id:owner,owner_key:'user:'+owner,status:'queued',plan:'free',attempts:1,input:{...input,householdRevision:inspectHousehold({mealcaddie_household_v1:raw}).revision}};
 const mocks={
  './supabase-admin':{getSupabaseAdminClient:()=>({auth:{admin:{getUserById:async id=>{reads.push(id);return {data:{user:{id,user_metadata:{mealcaddie_household_v1:raw}}},error:authError?{status:503}:null};}}}})},
  '@/lib/generation-identity':{generationIdentity:async()=>({owner:'user:'+owner,userId:owner,plan:'free',quota:'user:'+owner})},
  '@/lib/server-membership':{getRequestMembership:async()=>({userId:owner,plan:'free'})},
  './beta-feature-membership':{loadFeaturePlan:async()=> 'free'},
  './generation-meal-history':{recentGenerationMeals:async()=>({})},
  '@/lib/generation-jobs':{reserveGenerationJob:async(_identity,_key,data)=>{reservations++;job.input=data;return {job};},publicGenerationJob:j=>j,readGenerationJob:async()=>job},
  '@/lib/generation-dispatch':{dispatchGenerationJob:async()=>dispatches++},
  './generation-jobs':{claimGenerationJob:async()=>({job}),finishGenerationJob:async(_job,status,result,error,usage)=>finished.push({status,result,error,usage})},
  './beta-plan-engagement':{recordPlanEngagement:async()=>{}},
  './meal-generation':{generateMealPlan:async(_body,_plan,onUsage,_context,beforeProvider)=>{await beforeProvider();providerCalls++;onUsage({mock:true});raw=prefs({restrictions:'Milk allergy'});return Response.json({meals:[]});}},
  openai:class {chat={completions:{create:async()=>{providerCalls++;throw Error('Unexpected provider dispatch');}}};},
 };
 const load=loader(mocks);
 const request=(body={...input,householdRevision:job.input.householdRevision})=>new Request('http://localhost:3001/api/generate-list',{method:'POST',headers:{Origin:'http://localhost:3001','Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(body)});
 return{load,mocks,request,job,finished,reads,owner,set:v=>raw=v,error:()=>authError=true,counts:()=>({providerCalls,reservations,dispatches})};
}
test('genuine current account restrictions defeat stale requests and forged body owner/diet before reservation',async()=>withEnv(env,async()=>{
 for(const restrictions of ['Milk allergy','lactose intolerance','medical renal diet','unclear restriction']){
  const f=fixture();f.set(prefs({restrictions}));const api=f.load('app/api/generate-list/route.ts');
  const result=await api.POST(f.request({...input,userId:'other-owner',diet:'No preference',householdRevision:'null'}));
  assert.equal(result.status,422);assert.equal((await result.json()).code,'ALLERGY_GENERATION_RESTRICTED');assert.deepEqual(f.counts(),{providerCalls:0,reservations:0,dispatches:0});assert.deepEqual(f.reads,[f.owner]);
 }
}));
test('current unrestricted owner can reserve; unrelated preference change requires refreshed Review, not automatic new work',async()=>withEnv(env,async()=>{
 const f=fixture(),api=f.load('app/api/generate-list/route.ts');assert.equal((await api.POST(f.request())).status,202);assert.equal(f.counts().reservations,1);
 f.set(prefs({budget:90}));assert.equal((await api.POST(f.request())).status,409);assert.equal(f.counts().reservations,1);
}));
test('malformed or unavailable account metadata stops before quota and polling cannot redispatch a now-restricted job',async()=>withEnv(env,async()=>{
 for(const mode of ['malformed','unavailable','poll']){
  const f=fixture(),api=f.load('app/api/generate-list/route.ts');if(mode==='unavailable')f.error();else f.set(mode==='poll'?prefs({restrictions:'Milk allergy'}):{restrictions:'Milk allergy',unknown:1});
  const result=mode==='poll'?await api.GET(new Request('http://localhost:3001/api/generate-list?id='+f.job.id)):await api.POST(f.request());
  assert.equal(result.status,mode==='unavailable'?503:422);assert.deepEqual(f.counts(),{providerCalls:0,reservations:0,dispatches:0});
 }
}));
test('worker refuses changed restrictions before dispatch and withholds an in-flight result after a change',async()=>withEnv(env,async()=>{
 for(const changeBefore of [true,false]){
  const f=fixture();if(changeBefore)f.set(prefs({restrictions:'Sesame allergy'}));await f.load('lib/generation-worker.ts').processGenerationJob(f.job.id);
  assert.equal(f.counts().providerCalls,changeBefore?0:1);assert.equal(f.finished.length,1);assert.equal(f.finished[0].status,'failed');assert.equal(f.finished[0].result,null);
  assert.match(f.finished[0].error,changeBefore?/restricted|unavailable/:/settings changed/);
 }
}));
test('each actual structured recipe correction rechecks settings and sends no second request after restriction change',async()=>withEnv(env,async()=>{
 const f=fixture(),server=f.load('lib/household-restrictions-server.ts'),snapshot=await server.currentHouseholdForUser(f.owner);let calls=0;
 const client={chat:{completions:{create:async()=>{calls++;f.set(prefs({restrictions:'Milk allergy'}));return {choices:[{message:{content:'{}'}}]};}}}};
 const generate=f.load('lib/validated-food-generation.ts').generateValidatedFood;
 await assert.rejects(generate(client,{model:'synthetic',system:'mock only',user:'mock only',beforeRequest:()=>server.assertHouseholdUnchanged(f.owner,input,snapshot.revision),parse:v=>v,validate:()=>['Incomplete synthetic result']}),e=>e.code==='ALLERGY_GENERATION_RESTRICTED');assert.equal(calls,1);
}));
test('recipe, meal replacement and dessert replacement cannot ignore current account restrictions',async()=>withEnv(env,async()=>{
 for(const endpoint of ['get-recipe','replace-meal','replace-dessert']){
  const f=fixture();f.set(prefs({restrictions:'Milk allergy'}));const api=f.load('app/api/'+endpoint+'/route.ts');
  const body={...input,mealTitle:'Carrot skillet',mealNotes:'Synthetic only',ingredients:[{name:'Carrots',amount:'2'}],servings:2,rejectedMealTitle:'Carrot skillet',rejectedDessertTitle:'Old dessert'};
  const result=await api.POST(new Request('http://localhost:3001/api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
  assert.equal(result.status,422,endpoint+': '+JSON.stringify(await result.clone().json()));assert.equal(f.counts().providerCalls,0);
 }
}));
test('ordinary/Vault cached-household verification has no generation-job TTL and makes no provider request',async()=>withEnv(env,async()=>{
 const f=fixture(),api=f.load('app/api/get-recipe/route.ts');
 const result=await api.POST(new Request('http://localhost:3001/api/get-recipe',{method:'POST',body:JSON.stringify({mealTitle:'An old owned recipe',diet:'No preference',verifyHouseholdOnly:true})}));
 assert.equal(result.status,200);assert.equal((await result.json()).verified,true);assert.equal(f.counts().providerCalls,0);assert.equal(result.headers.get('cache-control'),'private, no-store');
}));
