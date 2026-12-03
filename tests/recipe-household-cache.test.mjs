import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/load-ts.mjs';
const meal={user_id:'a',day:'Day 1',name:'Synthetic stew',servings:2,notes:'Mock only',ingredients:[{name:'Carrots',amount:'2'}]};
const recipe={title:meal.name,prep_time_minutes:25,ingredients:['2 Carrots'],steps:['Prepare carrots.','Cook carrots.','Serve carrots.']};
function fixture(){
 const states=[],refs=[],saved=new Map();let si=0,ri=0;
 const react={useEffect:()=>{},useCallback:fn=>fn,useMemo:fn=>fn(),useRef:value=>{const i=ri++;return refs[i]??(refs[i]={current:value});},useState:value=>{const i=si++;if(!(i in states))states[i]=value;return[states[i],change=>{states[i]=typeof change==='function'?change(states[i]):change;}];}};
 const load=loader({react,'../lib/meal-request-headers':{getMealRequestHeaders:async()=>({})},'../lib/smart-cart-persistence':{loadStoredJson:key=>saved.get(key),saveStoredJson:(key,value)=>{saved.set(key,value);return true;}}});
 const executeHook=load('hooks/use-smart-cart-recipe.ts').useSmartCartRecipe;
 return{render:owner=>{si=0;ri=0;return executeHook({userId:owner,householdSize:2,diet:'No preference',avoidIngredients:'',availableEquipment:['Stovetop']});}};
}
test('a cached recipe stays hidden until current household verification succeeds; no extra recipe request is made',async()=>{
 const old=global.fetch,f=fixture();let calls=0,denied=false;
 global.fetch=async(_url,init)=>{calls++;const body=JSON.parse(init.body);if(body.verifyHouseholdOnly)return denied?Response.json({error:'Current restriction blocks instructions'},{status:422}):Response.json({verified:true});return Response.json(recipe);};
 try{
  await f.render('a').handleGetRecipe(meal);assert.ok(f.render('a').activeRecipe);assert.equal(calls,1);
  denied=true;await f.render('a').handleGetRecipe(meal);assert.equal(f.render('a').activeRecipe,undefined);assert.match(f.render('a').recipeError,/restriction/);assert.equal(calls,2);
 }finally{global.fetch=old;}
});
test('owner change immediately hides another owner cached recipe even before effects, and foreign references do not dispatch',async()=>{
 const old=global.fetch,f=fixture();let calls=0;global.fetch=async()=>{calls++;return Response.json(recipe);};
 try{await f.render('a').handleGetRecipe(meal);assert.ok(f.render('a').activeRecipe);assert.equal(f.render('b').activeRecipe,undefined);await f.render('b').handleGetRecipe(meal);assert.equal(calls,1);assert.equal(f.render('b').activeRecipe,undefined);}finally{global.fetch=old;}
});
test('an old owner response arriving after account switch is discarded without populating current cache',async()=>{
 const old=global.fetch,f=fixture();let release;global.fetch=async()=>{await new Promise(resolve=>release=resolve);return Response.json(recipe);};
 try{const pending=f.render('a').handleGetRecipe(meal);await new Promise(resolve=>setImmediate(resolve));f.render('b');release();await pending;assert.equal(f.render('b').activeRecipe,undefined);}finally{global.fetch=old;}
});
