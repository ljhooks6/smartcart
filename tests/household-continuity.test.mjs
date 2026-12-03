import test from 'node:test';
import assert from 'node:assert/strict';
import {loader,withEnv} from './helpers/load-ts.mjs';
const load=loader(),c=load('lib/household-continuity.ts'),a=load('lib/account-experience.ts'),d=load('lib/dietary-safety.ts'),safety=load('lib/food-safety-response.ts');
const prefs=extra=>a.householdPreferences.parse({complete:true,householdSize:2,budget:75,availableEquipment:['Stovetop'],...extra});
const snapshot=extra=>c.inspectHousehold({mealcaddie_household_v1:prefs(extra)});
const weekly=extra=>({...c.weeklyHouseholdDefaults(prefs({})),...extra});
const json=(body,status=200)=>Response.json(body,{status});

test('old blank/default weekly drafts cannot erase newly saved household restrictions',()=>{
 for(const diet of ['', 'No preference',d.writeDiet('',{allergies:[],preferences:[],customAllergies:'',intolerances:'',medical:''})]){
  const current=snapshot({restrictions:'Milk allergy'}),form=c.reconcileHousehold(weekly({diet}),current);
  assert.equal(safety.foodSafetyResponse({diet:c.effectiveHouseholdDiet(form.diet,current)},true).status,422);
  assert.equal(form.diet.includes('Milk allergy'),false,'current household restrictions are separate from historical weekly input');
 }
});
test('intentional weekly restrictions, ambiguous and malformed dietary text are preserved',()=>{
 for(const diet of ['Milk allergy','Medical kidney diet','uncertain old entry','\nMealCaddie dietary settings v1: {broken}',d.writeDiet('Vegan',{allergies:['Sesame'],preferences:[],customAllergies:'',intolerances:'lactose',medical:''})]){
  const form=c.reconcileHousehold(weekly({diet}),snapshot({}),prefs({restrictions:'Milk allergy'}));
  assert.equal(form.diet,diet);assert.equal(safety.foodSafetyResponse({diet:c.effectiveHouseholdDiet(form.diet,snapshot({}))},true).status,422);
 }
});
test('unchanged inherited values follow current settings while all legitimate weekly overrides survive',()=>{
 const before=prefs({}),after=snapshot({budget:90,prepTime:'Under 1 hour',householdSize:4,diet:'Vegan',availableEquipment:['Oven'],dislikes:'olives'});
 assert.deepEqual(c.reconcileHousehold(weekly({}),after,before),c.weeklyHouseholdDefaults(after.preferences));
 const overrides=weekly({budget:'40',householdSize:'3',prepTime:'No limit',diet:'Pescatarian',availableEquipment:['Grill'],avoidIngredients:'mushrooms'});
 assert.deepEqual(c.reconcileHousehold(overrides,after,before,c.weeklyPreferenceFields),overrides);
 assert.equal(c.reconcileHousehold(weekly({}),after,before,['budget']).budget,'75','explicit override equal to old default stays intentional');
});
test('legacy unknown-basis drafts keep meaningful ordinary answers, fill blanks, and do not mutate inputs',()=>{
 const form=weekly({budget:'42',diet:'Vegetarian',householdSize:''}),copy=JSON.stringify(form);
 const result=c.reconcileHousehold(form,snapshot({householdSize:5,budget:120}));
 assert.equal(result.budget,'42');assert.equal(result.diet,'Vegetarian');assert.equal(result.householdSize,'5');assert.equal(JSON.stringify(form),copy);
});
test('non-string dietary drafts and malformed local basis/override metadata fail closed rather than becoming unrestricted',()=>{
 for(const diet of [null,{allergies:['Milk']},42]){
  const result=c.reconcileHousehold(weekly({diet}),snapshot({}),{invalid:true},42);
  assert.match(result.diet,/Unreadable saved weekly dietary/);
  assert.equal(safety.foodSafetyResponse({diet:result.diet},true).status,422);
 }
});
test('reviewed household removal does not retain its derived restriction or remove a separate weekly restriction',()=>{
 const initial=snapshot({restrictions:'Milk allergy'}),changed=snapshot({restrictions:''});
 assert.match(c.effectiveHouseholdDiet('Vegan',initial),/Milk allergy/);
 assert.equal(c.effectiveHouseholdDiet('Vegan',changed),'Vegan');
 assert.match(c.effectiveHouseholdDiet('Sesame allergy',changed),/Sesame/);
});
test('semantic content revision is stable across object ordering and changes for settings; malformed original remains unresolved',()=>{
 const one=prefs({restrictions:'Milk allergy'}),reverse=Object.fromEntries(Object.entries(one).reverse());
 assert.equal(c.inspectHousehold({mealcaddie_household_v1:one}).revision,c.inspectHousehold({mealcaddie_household_v1:reverse}).revision);
 assert.notEqual(snapshot({budget:75}).revision,snapshot({budget:76}).revision);
 for(const raw of [{restrictions:'Milk allergy',unknown:'value'},'unreadable old data',{availableEquipment:'bad',restrictions:'Sesame'}]){
  const state=c.inspectHousehold({mealcaddie_household_v1:raw});assert.equal(state.malformed,true);assert.equal(safety.foodSafetyResponse({diet:c.effectiveHouseholdDiet('',state)},true).status,422);
 }
 assert.equal(c.inspectHousehold().malformed,false);
});

function serverFixture(){
 let metadata={},failure=false,foreign=false,reads=0;
 const api=loader({'./supabase-admin':{getSupabaseAdminClient:()=>({auth:{admin:{getUserById:async id=>{reads++;return {error:failure?{status:503}:null,data:{user:{id:foreign?'another-owner':id,user_metadata:metadata}}};}}}})}})('lib/household-restrictions-server.ts');
 return{api,set:raw=>{metadata={mealcaddie_household_v1:raw};},fail:()=>failure=true,foreign:()=>foreign=true,reads:()=>reads};
}
test('fresh owner Auth metadata defeats stale or manipulated client fields before generation; no cached JWT trust',async()=>{
 const f=serverFixture();f.set(prefs({restrictions:'Milk allergy'}));
 const r=await f.api.householdRequestCheck('real-owner',{diet:'No preference',householdRevision:'forged'},true);assert.equal(r.response.status,422);
 f.set(prefs({}));const stale=await f.api.householdRequestCheck('real-owner',{diet:'No preference',householdRevision:'old'},true);assert.equal(stale.response.status,409);
 const current=await f.api.currentHouseholdForUser('real-owner');assert.equal(f.api.householdBoundary({diet:'No preference',householdRevision:current.revision},current,true),null);
 assert.equal(f.reads(),3);
});
test('unavailable, foreign and malformed current metadata fail closed without exposing original values',async()=>{
 for(const mode of ['fail','foreign','malformed']){
  const f=serverFixture();if(mode==='malformed')f.set({restrictions:'private synthetic test restriction',unrecognized:1});else f[mode]();
  const r=await f.api.householdRequestCheck('owner',{diet:'No preference'},true);assert.equal(r.response.status,mode==='malformed'?422:503);
  assert.equal(JSON.stringify(await r.response.json()).includes('private synthetic test restriction'),false);
 }
});
test('a settings change between attempts freezes the next provider request; unknown ordinary preference remains weekly',async()=>{
 const f=serverFixture();f.set(prefs({diet:'Vegan'}));const original=await f.api.currentHouseholdForUser('owner');
 assert.equal(f.api.householdBoundary({diet:'Pescatarian'},original),null);
 await f.api.assertHouseholdUnchanged('owner',{diet:'No preference'},original.revision);
 f.set(prefs({restrictions:'Milk allergy'}));await assert.rejects(f.api.assertHouseholdUnchanged('owner',{diet:'No preference'},original.revision),e=>e.status===422);
});

test('household save requires exact owner-bound revision and explicit review for completed or unreadable settings',async()=>withEnv({ACCOUNT_EXPERIENCE_ENABLED:'true'},async()=>{
 let metadata={mealcaddie_household_v1:prefs({restrictions:'Milk allergy'})},writes=0;const old=global.fetch;
 const api=loader({'./personalization-server':{personAccess:async()=>({user:{id:'owner',user_metadata:metadata}})},'./beta-server':{betaJson:json,boundedJson:r=>r.json()}})('lib/household-server.ts');
 const request=body=>new Request('http://localhost:3001/api/account/onboarding',{method:'PUT',headers:{Origin:'http://localhost:3001',Authorization:'Bearer synthetic-owner','Content-Type':'application/json'},body:JSON.stringify(body)});
 global.fetch=async(url,init)=>{writes++;assert.equal(init.headers.Authorization,'Bearer synthetic-owner');assert.deepEqual(Object.keys(JSON.parse(init.body).data),['mealcaddie_household_v1']);metadata={...metadata,...JSON.parse(init.body).data};return json({id:'owner',user_metadata:metadata});};
 try{
  const base=c.inspectHousehold(metadata).revision,preferences=prefs({restrictions:''});
  for(const body of [preferences,{preferences,expectedRevision:'old',reviewed:true},{preferences,expectedRevision:base,reviewed:false},{preferences,expectedRevision:base,reviewed:true,user_id:'foreign'}])assert.notEqual((await api.householdPut(request(body))).status,200);
  assert.equal(writes,0);
  assert.equal((await api.householdPut(request({preferences,expectedRevision:base,reviewed:true}))).status,200);assert.equal(writes,1);
  assert.equal((await api.householdPut(request({preferences:prefs({budget:99}),expectedRevision:base,reviewed:true}))).status,409,'stale second tab cannot overwrite a completed first save');assert.equal(writes,1);
 }finally{global.fetch=old;}
}));
