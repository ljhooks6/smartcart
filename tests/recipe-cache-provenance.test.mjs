import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/load-ts.mjs';
import {stew,inventory} from './fixtures/confirmed-stew.mjs';

test('cache requires a fresh authoritative check; expiry, inventory changes and account switching cannot expose old instructions',async()=>{
 const disk=new Map(),slots=[];let cursor=0,pending=[],dirty=false,deny=false,cacheValid=true,binding='a'.repeat(64),calls=[];
 const memo=(fn,deps)=>{const i=cursor++;if(!slots[i]||deps.some((d,n)=>d!==slots[i].deps[n]))slots[i]={deps,value:fn()};return slots[i].value;};
 const React={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{const next=typeof value==='function'?value(slots[i]):value;if(next!==slots[i]){slots[i]=next;dirty=true;}}];},useRef(initial){const i=cursor++;return slots[i]??(slots[i]={current:initial});},useMemo:memo,useCallback:(fn,deps)=>memo(()=>fn,deps),useEffect(fn,deps){const i=cursor++;if(!slots[i]||deps.some((d,n)=>d!==slots[i][n])){slots[i]=deps;pending.push(fn);}}};
 const use=loader({react:React,'../lib/meal-request-headers':{getMealRequestHeaders:async()=>({'Content-Type':'application/json'})},'../lib/smart-cart-persistence':{loadStoredJson:key=>disk.get(key)??null,saveStoredJson:(key,value)=>{disk.set(key,value);return true;}}})('hooks/use-smart-cart-recipe.ts').useSmartCartRecipe;
 const props={householdSize:2,userId:'one',diet:'No preference',avoidIngredients:'',availableEquipment:['Stovetop'],pantryEntries:inventory,pantryReviewRequired:false,mealSourceMode:'pantry-only'};
 const render=()=>{let result;for(let n=0;n<10;n++){dirty=false;cursor=0;result=use(props);const tasks=pending;pending=[];tasks.forEach(fn=>fn());if(!dirty)return result;}throw Error('Hook failed to settle');};
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{assert.equal(url,'/api/get-recipe');const body=JSON.parse(options.body);calls.push(body.verifyOnly?'verify':'generate');if(deny)return Response.json({error:'Generation provenance expired.'},{status:410});return body.verifyOnly?Response.json({recipeBinding:binding,recipeProvenanceVersion:2,cachedRecipeValid:cacheValid}):Response.json({title:stew.name,prep_time_minutes:40,ingredients:stew.ingredients.map(i=>i.amount+' '+i.name),steps:['Reviewed prepare.','Reviewed cook.','Reviewed serve.'],recipeBinding:binding,recipeProvenanceVersion:2});};
 try{
  let hook=render();const meal={...stew,user_id:'one',day:'Day 1',notes:'',pantryOnly:true,pantryPlanId:'10000000-0000-4000-8000-000000000001',generationPlanId:'10000000-0000-4000-8000-000000000001',pantryTimeLimit:60};
  await hook.handleGetRecipe(meal);hook=render();assert.ok(hook.activeRecipe);assert.deepEqual(calls,['verify','generate']);
  assert.equal([...disk.values()][0][0].source,hook.activeRecipeSource,'Cook checkoffs and verified cache must use one storage identity');
  await hook.handleGetRecipe(meal);hook=render();assert.deepEqual(calls,['verify','generate','verify']);assert.ok(hook.activeRecipe);
  deny=true;const pendingCheck=hook.handleGetRecipe(meal);assert.equal(render().activeRecipe,undefined,'Old cache must be hidden while verification is pending');await pendingCheck;hook=render();assert.equal(hook.activeRecipe,undefined);assert.match(hook.recipeError,/expired/);assert.equal(disk.size,1,'Saved content is retained, not deleted');
  deny=false;binding='b'.repeat(64);await hook.handleGetRecipe(meal);hook=render();assert.deepEqual(calls.slice(-2),['verify','generate']);
  cacheValid=false;await hook.handleGetRecipe(meal);hook=render();assert.deepEqual(calls.slice(-2),['verify','generate'],'Rejected cached content must not be reused');
  props.pantryEntries=inventory.map((i,n)=>n?i:{...i,quantity:1});assert.equal(render().activeRecipe,undefined);
  props.userId='two';hook=render();assert.equal(hook.activeRecipeMeal,null);assert.deepEqual(hook.recipeCache,{});
 }finally{globalThis.fetch=oldFetch;}
});
