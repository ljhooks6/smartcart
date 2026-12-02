import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {loader,withEnv} from './helpers/load-ts.mjs';
import {generationPostgresLab} from './helpers/generation-postgres-lab.mjs';
import {stew,actions,inventory,input} from './fixtures/confirmed-stew.mjs';
const raw=JSON.parse(readFileSync(new URL('./fixtures/pantry-six-dinners.json',import.meta.url)));
const names={Rice:'Dry white rice','Black beans':'Cooked black beans',Chickpeas:'Cooked chickpeas'};
const rejectedCook=JSON.parse(readFileSync(new URL('./fixtures/cook-live-rejections.json',import.meta.url))).candidates;
async function setup(){
 const lab=await generationPostgresLab(),user=lab.people[0].id,requests=[];let calls=0,reply=actions;
 const overrides={'./supabase-admin':{getSupabaseAdminClient:()=>lab.admin},'@/lib/product-access':{requireProductAccess:async()=>null},'@/lib/legal-agreements':{requireAgreements:async()=>null},'@/lib/server-membership':{getRequestMembership:async()=>({plan:'free',userId:user})},'@/lib/beta-pilot-ai':{pilotAIBudget:async()=>null}};
 class Provider{chat={completions:{create:async options=>{calls++;requests.push(structuredClone(options));return {choices:[{message:{content:JSON.stringify(Array.isArray(reply)?reply[Math.min(calls-1,reply.length-1)]:reply)}}]};}}};}
 const load=loader({...overrides,openai:Provider}),proof=load('lib/recipe-provenance.ts'),api=load('app/api/get-recipe/route.ts');
 async function seed(sourceInput=input,meal=stew,owner=user){
  const id=randomUUID();await lab.db.query('insert into smartcart_generation_jobs(id,owner_key,quota_key,user_id,request_key,input_hash,input,plan,status,result) values($1,$2,$2,$3,$4,$5,$6,$7,$8,$9)',[id,'user:'+owner,owner,randomUUID(),'synthetic',JSON.stringify(sourceInput),'free','completed',JSON.stringify({meals:[meal],desserts:[]})]);return id;
 }
 const id=await seed(),body={mealTitle:stew.name,servings:2,ingredients:stew.ingredients,pantryOnly:true,pantryPlanId:id,generationPlanId:id,pantryInventory:inventory,maximumMinutes:60,availableEquipment:['Stovetop'],diet:'No preference'};
 const post=patch=>api.POST(new Request('http://localhost:3052/api/get-recipe',{method:'POST',body:JSON.stringify({...body,...patch})}));
 return {lab,user,id,body,load,proof,seed,post,requests,calls:()=>calls,setReply:value=>{reply=value;},close:()=>lab.close()};
}

test('authoritative owner source binds quantities, forms, servings, flags and IDs before provider work',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  const checked=await f.post({verifyOnly:true});assert.equal(checked.status,200,JSON.stringify(await checked.clone().json()));assert.equal(f.calls(),0);
  const r=await f.post({});assert.equal(r.status,200,JSON.stringify(await r.clone().json()));const result=await r.json();assert.equal(result.recipeProvenanceVersion,2);assert.equal(f.calls(),1);assert.equal(result.steps.length,7);assert.deepEqual(result.ingredients,stew.ingredients.map(i=>i.amount+' '+i.name));
  assert.equal((await (await f.post({verifyOnly:true,cachedRecipe:result})).json()).cachedRecipeValid,true);
  for(const cachedRecipe of [{...result,steps:['Add milk.','Heat.','Serve.']},{...result,pantryActions:undefined},{...result,ingredients:['2 cups Milk']},{...result,pantryActions:{...result.pantryActions,actions:result.pantryActions.actions.map(a=>({...a,minutes:0}))}}])assert.equal((await (await f.post({verifyOnly:true,cachedRecipe})).json()).cachedRecipeValid,false);
  assert.equal(f.calls(),1,'Cache inspection must never dispatch a provider request');
  const other=await f.seed(input,stew,f.lab.people[1].id),wrong=await f.seed(input,{...stew,name:'Different meal'});
  const manipulations=[{pantryOnly:false},{pantryPlanId:other,generationPlanId:other},{generationPlanId:wrong,pantryPlanId:wrong},{generationPlanId:other},{servings:4},{ingredients:stew.ingredients.map((i,n)=>n?i:{...i,amount:'4 cup'})},{ingredients:stew.ingredients.map((i,n)=>n?i:{...i,name:'Dried chickpeas'})},{mealTitle:'Invented dinner'}];
  for(const patch of manipulations){const response=await f.post(patch);assert.ok([409,410].includes(response.status),JSON.stringify({patch,error:await response.json()}));assert.equal(f.calls(),1);}
  const stripped=await f.post({pantryOnly:undefined,pantryPlanId:undefined,generationPlanId:undefined,pantryInventory:undefined});assert.equal(stripped.status,422);assert.equal(f.calls(),1);
  await assert.rejects(f.proof.resolveRecipeProvenance(f.lab.people[1].id,f.body),e=>e.status===410);
  await assert.rejects(f.proof.resolveRecipeProvenance(null,f.body),e=>e.status===401);
 }finally{await f.close();}
}));

test('original restrictions/equipment/time survive cleared client values; expired sources cannot authorize cache or generation',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  const proof=await f.proof.resolveRecipeProvenance(f.user,f.body);assert.equal(proof.maximumMinutes,45);
  assert.equal((await f.post({maximumMinutes:240,verifyOnly:true})).status,200);
  for(const patch of [{availableEquipment:['Oven']},{maximumMinutes:30}])assert.equal((await f.post(patch)).status,422);
  await f.lab.db.query('update smartcart_generation_jobs set input=$1 where id=$2',[JSON.stringify({...input,diet:'Milk allergy'}),f.id]);assert.equal((await f.post({diet:'No preference',originalDietaryRestrictions:'No preference'})).status,422);assert.equal(f.calls(),0);
  await f.lab.db.query("update smartcart_generation_jobs set created_at=now()-interval '31 days' where id=$1",[f.id]);assert.equal((await f.post({verifyOnly:true})).status,410);assert.equal(f.calls(),0);
 }finally{await f.close();}
}));

test('ordinary source remains ordinary; verified replacements append atomically without changing the original snapshot or other owners',async()=>{
 const f=await setup();try{
  const id=await f.seed({...input,mealSourceMode:'pantry-and-store'}),request={...f.body,generationPlanId:id,pantryPlanId:undefined,pantryOnly:false};
  const proof=await f.proof.resolveRecipeProvenance(f.user,request);assert.equal(proof.pantryOnly,false);
  const replacement={name:'Verified replacement',servings:2,ingredients:[{name:'Chicken breast',amount:'1 lb'}]};
  await f.proof.persistOrdinaryReplacement(proof,replacement);
  await assert.rejects(f.proof.persistOrdinaryReplacement(proof,{...replacement,name:'Concurrent loser'}),e=>e.code==='REPLACEMENT_NOT_SAVED');
  const next=await f.proof.resolveRecipeProvenance(f.user,{...request,mealTitle:replacement.name,ingredients:replacement.ingredients});assert.equal(next.pantryOnly,false);
  assert.deepEqual(next.source.input,{...input,mealSourceMode:'pantry-and-store'});assert.deepEqual(next.source.result.meals,[stew]);assert.equal(next.source.result.recipeReplacements.length,1);
  await assert.rejects(f.proof.persistOrdinaryReplacement(await f.proof.resolveRecipeProvenance(f.user,f.body),replacement),e=>e.status===409);
 }finally{await f.close();}
});

test('legacy lookup rejects identical meals with different original restrictions; explicit own record stays unambiguous',async()=>{
 const f=await setup();try{
  await f.seed({...input,diet:'Milk allergy'});
  await assert.rejects(f.proof.resolveRecipeProvenance(f.user,{...f.body,generationPlanId:undefined,pantryPlanId:undefined}),e=>e.code==='RECIPE_PROVENANCE_MISMATCH');
  assert.equal((await f.proof.resolveRecipeProvenance(f.user,f.body)).planId,f.id);
 }finally{await f.close();}
});

test('legitimate ordinary recipe requests keep their existing model path and exact ingredients',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  const meal={name:'Chicken skillet',servings:2,prep_time_minutes:20,ingredients:[{name:'Chicken breast',amount:'1 lb'}]},id=await f.seed({...input,mealSourceMode:'pantry-and-store'},meal);
  f.setReply({title:meal.name,prep_time_minutes:20,ingredients:['1 lb Chicken breast'],steps:['Cut the chicken breast.','Cook the chicken in a skillet on the stovetop.','Use a food thermometer to check 165°F/74°C before serving.']});
  const r=await f.post({mealTitle:meal.name,ingredients:meal.ingredients,generationPlanId:id,pantryPlanId:undefined,pantryOnly:false});assert.equal(r.status,200,JSON.stringify(await r.clone().json()));assert.equal(f.calls(),1);assert.equal((await r.json()).pantryContractVersion,undefined);
 }finally{await f.close();}
}));

test('forged ordinary mode cannot authorize a Pantry Only replacement',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  const bodies=[['replace-meal',{rejectedMealTitle:stew.name}],['replace-dessert',{rejectedDessertTitle:stew.name}]];
  for(const [endpoint,extra] of bodies){const api=f.load(`app/api/${endpoint}/route.ts`),response=await api.POST(new Request('http://localhost:3052/api/'+endpoint,{method:'POST',body:JSON.stringify({...input,...extra,mealSourceMode:'pantry-and-store',generationPlanId:f.id,sourceIngredients:stew.ingredients,sourceServings:2})}));assert.equal(response.status,422,JSON.stringify(await response.json()));assert.equal(f.calls(),0);}
 }finally{await f.close();}
}));

test('ordinary meal and dessert replacements retain verifiable provenance without changing the original plan',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  for(const [endpoint,title,reply] of [
   ['replace-meal','Chicken skillet',{title:'Turkey skillet',description:'Tender turkey in a warm skillet.',prepTime:20,ingredients:['1 lb Turkey breast']}],
   ['replace-dessert','Fruit dessert',{title:'Banana oat pudding',description:'A warm banana and oat pudding.',ingredients:[{name:'Bananas',amount:'2',price:1},{name:'Rolled oats',amount:'1/2 cup',price:.5}]}],
  ]){
   const source={name:title,servings:2,prep_time_minutes:40,ingredients:[{name:'Chicken breast',amount:'1 lb'}]},id=await f.seed({...input,mealSourceMode:'pantry-and-store'},source);
   f.setReply(reply);const api=f.load(`app/api/${endpoint}/route.ts`),key=endpoint==='replace-meal'?'rejectedMealTitle':'rejectedDessertTitle';
   const r=await api.POST(new Request('http://localhost:3052/api/'+endpoint,{method:'POST',body:JSON.stringify({...input,mealSourceMode:'pantry-and-store',[key]:title,generationPlanId:id,sourceIngredients:source.ingredients,sourceServings:2})}));
   const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));assert.equal(data.generationPlanId,id);
   const items=endpoint==='replace-meal'?f.load('lib/recipe-ingredients.ts').replacementIngredientItems(data.ingredients):data.ingredients;
   const proof=await f.proof.resolveRecipeProvenance(f.user,{mealTitle:data.title,ingredients:items,servings:2,generationPlanId:id});
   assert.equal(proof.pantryOnly,false);assert.equal(proof.source.result.recipeReplacements.length,1);assert.deepEqual(proof.source.result.meals,[source]);
  }
  assert.equal(f.calls(),2);
 }finally{await f.close();}
}));

test('practical cooking rejects dry rice, unknown foods, implausible hydration, portions, timing, order and repeated additions',()=>{
 const c=loader()('lib/pantry-recipe-contract.ts');
 assert.deepEqual(c.pantryCookingScopeProblems(stew.ingredients,2,45,['Stovetop']),[]);assert.deepEqual(c.pantryRecipeProblems(actions,stew.ingredients,45,['Stovetop']),[]);
 const rice={...raw.meals[0],ingredients:raw.meals[0].ingredients.map(i=>({...i,name:names[i.name]??i.name}))};assert.ok(c.pantryCookingScopeProblems(rice.ingredients,2,60,['Stovetop']).length);
 for(const ingredients of [stew.ingredients.filter(i=>i.name!=='Carrots'),[...stew.ingredients,{name:'Unknown sauce',amount:'1 cup'}],stew.ingredients.map(i=>i.name==='Water'?{...i,amount:'1 tsp'}:i),stew.ingredients.map(i=>i.name==='Cooked chickpeas'?{...i,amount:'1 tbsp'}:i)])assert.ok(c.pantryCookingScopeProblems(ingredients,2,45,['Stovetop']).length);
 for(const value of [{...actions,actions:[...actions.actions].reverse()},{...actions,actions:actions.actions.map(a=>({...a,minutes:0}))},{...actions,actions:actions.actions.map((a,i)=>i===1?{...a,ingredientIds:[5,5]}:a)},{...actions,prep_time_minutes:30}])assert.ok(c.pantryRecipeProblems(value,stew.ingredients,45,['Stovetop']).length);
 const text=c.renderPantryActions(actions,stew.ingredients,2).join(' ');assert.match(text,/medium-low/);assert.match(text,/165°F\/74°C/);assert.match(text,/only oil addition/);assert.doesNotMatch(text,/side salad|Serve with rice/);
});

test('recorded live prose is rejected; shared stages preserve IDs, timings and total-time checks',()=>{
 const c=loader()('lib/pantry-recipe-contract.ts'),stages=c.pantryCookingStages(stew.ingredients);
 assert.deepEqual(stages.map(s=>s.action),['chop','heat','saute','saute','mix','simmer','serve']);
 assert.deepEqual(stages.map(s=>s.ingredientIds),[[1,2,3,4],[5],[2,3,5],[2,3,4,5],[0,1,6,7,8],[0,1,2,3,4,5,6,7,8],[0,1,2,3,4,5,6,7,8]]);
 assert.deepEqual(stages.map(s=>[s.minMinutes,s.maxMinutes]),[[5,12],[1,2],[8,12],[1,2],[1,2],[15,20],[1,2]]);
 for(const candidate of rejectedCook){const parsed=c.pantryActionSchema.safeParse(candidate);assert.equal(parsed.success,false);assert.equal(parsed.error.issues.filter(i=>i.path.at(-1)==='action').length,7);}
 // Counterfactual test values only: never normalize rejected provider output in production.
 const coded=rejectedCook.map(candidate=>({...candidate,actions:candidate.actions.map((a,i)=>({...a,action:stages[i].action}))}));
 assert.deepEqual(c.pantryRecipeProblems(coded[0],stew.ingredients,45,['Stovetop']),[]);
 assert.match(c.pantryRecipeProblems(coded[1],stew.ingredients,45,['Stovetop']).join(' '),/Elapsed preparation/);
 assert.deepEqual(c.pantryRecipeProblems({...coded[1],prep_time_minutes:42},stew.ingredients,45,['Stovetop']),[]);
});

test('Cook correction explicitly requests enum codes and rejects both recorded invalid responses without rendering',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  f.setReply(rejectedCook);const response=await f.post({});assert.equal(response.status,422);const data=await response.json();assert.equal(data.steps,undefined);assert.equal(data.pantryActions,undefined);assert.equal(f.calls(),2);
  const system=f.requests[0].messages[0].content,user=JSON.parse(f.requests[0].messages[1].content);
  assert.match(system,/literal enum code/);assert.deepEqual(user.stages.map(s=>s.action),['chop','heat','saute','saute','mix','simmer','serve']);
  const correction=f.requests[1].messages.at(-1).content;assert.match(correction,/actions\.0\.action/);assert.match(correction,/not a cooking sentence/);assert.doesNotMatch(correction,/positive ingredient prices/);
 }finally{await f.close();}
}));

test('one mocked correction accepts compliant codes without changing ingredients, provenance or retry bounds',async()=>withEnv({OPENAI_API_KEY:'mock-only'},async()=>{
 const f=await setup();try{
  f.setReply([rejectedCook[0],actions]);const response=await f.post({});assert.equal(response.status,200,JSON.stringify(await response.clone().json()));const data=await response.json();assert.equal(f.calls(),2);assert.equal(data.steps.length,7);assert.equal(data.recipeProvenanceVersion,2);assert.deepEqual(data.ingredients,stew.ingredients.map(i=>i.amount+' '+i.name));
 }finally{await f.close();}
}));
