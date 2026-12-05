import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loader,withEnv} from "./helpers/load-ts.mjs";

const load=loader();
const {cookCapability, legacyPantryCookMethod}=load("lib/cook-capability.ts");
const {fitPantryPlan}=load("lib/pantry-plan-quantities.ts");
const {deriveGroceryLists}=load("lib/grocery-list.ts");
const replay=JSON.parse(readFileSync(new URL("./fixtures/assignment16-six-meals.json",import.meta.url)));
const explicit=new Map([["Rice","Dry white rice"],["Black beans","Cooked black beans"],["Chickpeas","Cooked chickpeas"]]);
const clarified=replay.map(d=>({...d,ingredients:d.ingredients.map(i=>({...i,name:explicit.get(i.name)??i.name}))}));
const fields={servings:2,equipment:["Stovetop"],maximumMinutes:60};
const stew={...fields,method:"legume-stew-v1",ingredients:clarified[1].ingredients};
const items=rows=>rows.map(([name,amount])=>({name,amount,price:0}));
const skillet={...fields,method:"legume-skillet-v1",ingredients:items([
 ["Cooked chickpeas","1 cup"],["Carrots","1 each"],["Onions","1 each"],["Tomatoes","1 each"],["Olive oil","1 tbsp"],["Water","3 tbsp"],
])};
const salad={...fields,method:"canned-legume-salad-v1",equipment:[],ingredients:items([
 ["Canned black beans (drained)","1 cup"],["Cucumber","1 each"],["Tomatoes","1 each"],["Olive oil","1 tbsp"],
])};
const fruit={...fields,method:"fruit-cups-v1",equipment:[],ingredients:items([["Apple","1 each"],["Banana","1 each"]])};
const inventory=items=>items.filter(i=>i.name!=="Water").map(i=>{
 const {value,unit}=load("lib/ingredient-quantity.ts").parseQuantity(i.amount);
 return {name:i.name,status:"owned",quantity:value,unit};
});
const planInput=entries=>({pantryInventory:entries,combinedPantryItems:entries.map(i=>i.name).join(", ")});

test("six-meal replay retains both clarified non-rice meals and rejects all four dry-rice dishes",()=>{
 const result=clarified.map(d=>cookCapability({...d,...fields,method:/soup|ragout|stew/i.test(d.name)?"legume-stew-v1":"legume-skillet-v1"}));
 assert.deepEqual(result.map(value=>value.ready),[false,true,false,false,false,true]);
 const raw=replay.map(d=>cookCapability({...d,...fields,method:legacyPantryCookMethod(d.name)}));
 assert.equal(raw.some(value=>value.ready),false);
});

test("eligible methods account for every ingredient in exactly one addition, time and servings",()=>{
 for(const input of [stew,skillet,salad,fruit]){
  const result=cookCapability(input);
  assert.equal(result.ready,true,JSON.stringify(result));
  assert.deepEqual(result.steps.flatMap(stage=>stage.ingredientIds).sort((a,b)=>a-b),input.ingredients.map((_,i)=>i));
  assert.equal(result.totalMinutes,result.prepMinutes+result.cookMinutes);
  assert.match(result.steps.at(-1).instruction,/2 portions/);
  if(result.cookMinutes)assert.match(result.steps.map(step=>step.instruction).join(" "),/165°F\/74°C/);
  else assert.doesNotMatch(result.steps.map(step=>step.instruction).join(" "),/165°F|stovetop/);
 }
});

test("method choice cannot introduce guessed rice, proteins, raw sprouts, unmeasured packages or dry-to-cooked interchange",()=>{
 for(const name of ["Dry white rice","Cooked white rice","Beans","Dried chickpeas","Frozen tomatoes","Raw chicken","Cooked turkey","Alfalfa sprouts"]){
  const result=cookCapability({...skillet,ingredients:[...skillet.ingredients,{name,amount:"1 cup"}]});
  assert.equal(result.ready,false,name);
 }
 assert.equal(cookCapability({...salad,ingredients:salad.ingredients.map((i,index)=>index===0?{...i,amount:"1 can"}:i)}).code,"quantity");
 assert.equal(cookCapability({...salad,ingredients:salad.ingredients.map((i,index)=>index===0?{...i,name:"Cooked black beans"}:i)}).code,"form");
});

test("insufficient time, equipment, changed servings and incompatible measured amounts fail closed",()=>{
 assert.equal(cookCapability({...stew,maximumMinutes:43}).code,"time");
 assert.equal(cookCapability({...skillet,maximumMinutes:30}).code,"time");
 assert.equal(cookCapability({...skillet,equipment:["Oven"]}).code,"equipment");
 assert.equal(cookCapability({...salad,servings:5}).code,"servings");
 assert.equal(cookCapability({...skillet,servings:3}).code,"quantity");
 assert.equal(cookCapability({...skillet,ingredients:[...skillet.ingredients,{name:"Carrot",amount:"1 each"}]}).code,"quantity");
 assert.equal(cookCapability({...skillet,ingredients:skillet.ingredients.map(i=>i.name==="Water"?{...i,amount:"1 tsp"}:i)}).code,"quantity");
});

test("mixed method candidates do not allocate rejected food, and shared stock stays conserved",()=>{
 const entries=inventory(skillet.ingredients);
 const bad={ingredients:[...skillet.ingredients,{name:"Coleslaw",amount:"1 cup"}]};
 const result=fitPantryPlan([bad,skillet,skillet],[],planInput(entries));
 assert.deepEqual(result.meals,[skillet]);
 assert.equal(entries[0].quantity,1);
});

test("new Pantry Only planning returns an honest, purchase-free partial result with one mocked attempt",()=>withEnv({OPENAI_API_KEY:"mock"},async()=>{
 const stock=[...inventory(salad.ingredients),{name:"Dry white rice",quantity:2,unit:"cup",status:"owned"}];
 let calls=0,system;
 const dishes=[
  {...clarified[0],day:"Day 1",prep_time_minutes:40,ingredients:clarified[0].ingredients.map(i=>({...i,price:0})),cookMethod:"legume-skillet-v1"},
  {name:"Comforting salad",description:"A bright salad with crisp vegetables.",day:"Day 2",servings:2,prep_time_minutes:15,ingredients:salad.ingredients,cookMethod:salad.method},
 ];
 class Provider {chat={completions:{create:async input=>{
  calls++;system=input.messages[0].content;
  return {choices:[{message:{content:JSON.stringify({meals:dishes,desserts:[],estimated_total_cost:0,budget_summary:"Synthetic inventory only",upgrade_available:false})}}]};
 }}};}
 const run=loader({openai:Provider,"./beta-pilot-ai":{pilotAIBudget:async()=>null}})("lib/meal-generation.ts").generateMealPlan;
 const result=await run({...planInput(stock),mealSourceMode:"pantry-only",householdSize:2,budget:65,diet:"No preference",
   availableEquipment:["Stovetop"],prepTime:"60 minutes"},"free",undefined,{},undefined,true);
 assert.equal(result.status,200);
 assert.equal(calls,1);
 const plan=await result.json();
 assert.equal(plan.meals.length,1);
 assert.equal(plan.meals[0].cookMethod,salad.method);
 assert.match(plan.planning_notice,/1 of up to 7/);
 assert.equal(plan.estimated_total_cost,0);
 assert.match(system,/Include cookMethod/);
}));

test("Pantry Only stock questions never become implied grocery purchases or qualitative coverage",()=>{
 const name="Carrots", week=[{name:"Synthetic skillet",recipeMode:"pantry-only",ingredients:items([[name,"2 each"]])}];
 const base={weeklyMenu:week,savedDesserts:[],fullyStocked:new Set(),runningLow:new Set(),restock:new Set()};
 const unknown=deriveGroceryLists(base);
 const key=unknown.checkPantryList[0].pantry_decision_key;
 const attempted=deriveGroceryLists({...base,pantryDecisions:{carrot:{requirement:key,answer:"buy"}}});
 assert.equal(attempted.derivedGroceryList.length,0);
 assert.equal(attempted.checkPantryList.length,1);
 assert.equal(deriveGroceryLists({...base,pantryEntries:[{name,status:"owned",quantity:2,unit:"each"}]}).skippedGroceryList.length,1);
});

test("dedicated synthetic key ring validates old caches across rotation and fails safely after revocation",()=>withEnv({MEALCADDIE_RECIPE_KEYS:"first:"+"a".repeat(64)},async()=>{
 const {issueRecipeProof,resolveRecipeProof,issueInstructionProof,verifyInstructionProof,recipeCacheDigest,recipeSigningAvailable}=load("lib/recipe-provenance.ts");
 const dish={name:"Tasty stew",servings:2,ingredients:stew.ingredients};
 const proof=issueRecipeProof("owner",dish,{origin:"generated",mode:"pantry-only",cookMethod:"legume-stew-v1",diet:"No preference",avoidIngredients:"",equipment:["Stovetop"],maximumMinutes:45});
 const recipe={title:dish.name,prep_time_minutes:44,ingredients:["1 cup Cooked chickpeas"],steps:["Simmer"],guided:{method:"Stew",prepMinutes:12,cookMinutes:32,stageTitles:["Simmer"]}};
 const digest=recipeCacheDigest(proof,["restrictions-v1"],recipe), instruction=issueInstructionProof("owner",digest);
 const second="second:"+"b".repeat(64);
 await withEnv({MEALCADDIE_RECIPE_KEYS:second+",first:"+"a".repeat(64)},()=>{
  assert.equal(resolveRecipeProof("owner",proof,dish).cookMethod,"legume-stew-v1");
  assert.ok(verifyInstructionProof("owner",digest,instruction));
  assert.equal(verifyInstructionProof("owner",recipeCacheDigest(proof,["restrictions-v1"],{...recipe,guided:{...recipe.guided,cookMinutes:10}}),instruction),false);
  assert.equal(verifyInstructionProof("someone else",digest,instruction),false);
  assert.match(issueInstructionProof("owner",digest),/^second\./);
 });
 for(const config of [second,"first:invalid",undefined]){
  await withEnv({MEALCADDIE_RECIPE_KEYS:config},()=>{
   assert.equal(resolveRecipeProof("owner",proof,dish),null);
   assert.equal(verifyInstructionProof("owner",digest,instruction),false);
   assert.equal(recipeSigningAvailable(),config===second);
  });
 }
}));
