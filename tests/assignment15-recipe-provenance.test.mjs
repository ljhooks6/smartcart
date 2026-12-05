import test from "node:test";
import assert from "node:assert/strict";
import { loader, withEnv } from "./helpers/load-ts.mjs";

const env = { OPENAI_API_KEY:"mock-only", MEALCADDIE_RECIPE_KEYS:"v1:"+"a".repeat(64) };
const ordinary = { origin:"generated", mode:"pantry-and-store", diet:"No preference", avoidIngredients:"", equipment:["Stovetop"], maximumMinutes:45 };
const meal = { name:"Weeknight stew", description:"Carrot stew", servings:2, ingredients:[{name:"Carrots",amount:"250 g"}] };
const owner = "user:synthetic-owner";

function fixture() {
  let currentOwner = "synthetic-owner", revision = "unrestricted", allowed = true, calls = 0;
  const load = loader({
    "@/lib/product-access":{requireProductAccess:async()=>null},
    "@/lib/legal-agreements":{requireAgreements:async()=>null},
    "@/lib/server-membership":{getRequestMembership:async()=>allowed?{userId:currentOwner,plan:"free"}:{status:401,error:"Sign in"}},
    "@/lib/beta-pilot-ai":{pilotAIBudget:async()=>null},
    "@/lib/household-restrictions-server":{
      householdRequestCheck:async()=>({response:revision==="restricted"?Response.json({code:"ALLERGY_GENERATION_RESTRICTED"},{status:422}):null,snapshot:{revision,preferences:{restrictions:""}}}),
      assertHouseholdUnchanged:async()=>{},
      householdChangedResponse:()=>null,
    },
    "@/lib/validated-food-generation":{generateValidatedFood:async(_client,options)=>{
      calls++;
      if (options.system.startsWith("Return JSON only")) {
        const {stages}=JSON.parse(options.user);
        const duration=[8,1,10,1,1,18,1];
        const value=options.parse({prep_time_minutes:45,actions:stages.map(({action,ingredientIds},i)=>({action,ingredientIds,minutes:duration[i]}))});
        assert.deepEqual(options.validate(value),[]);
        return value;
      }
      return {title:meal.name,prep_time_minutes:20,ingredients:["250 g Carrots"],steps:["Wash the carrots.","Cut the carrots.","Cook the carrots in a saucepan."]};
    }},
  });
  const proofs = load("lib/recipe-provenance.ts");
  const {POST} = load("app/api/get-recipe/route.ts");
  const request = (dish=meal, extra={}) => POST(new Request("http://localhost:3052/api/get-recipe",{
    method:"POST",body:JSON.stringify({mealTitle:dish.name,mealNotes:dish.description,servings:dish.servings,ingredients:dish.ingredients,diet:"No preference",...extra}),
  }));
  return {proofs,request,as:id=>{currentOwner=id;},revoke:()=>{allowed=false;},revision:value=>{revision=value;},calls:()=>calls,load};
}

test("durable proof survives serialization, key rotation, and the 30-day/latest-100 job boundary",()=>withEnv(env,async()=>{
  const {proofs}=fixture();
  const olderWeek=JSON.parse(JSON.stringify({...meal,assigned:"Monday",recipeProof:proofs.issueRecipeProof(owner,meal,ordinary)}));
  await withEnv({MEALCADDIE_RECIPE_KEYS:"v2:"+"b".repeat(64)+","+env.MEALCADDIE_RECIPE_KEYS},()=>{
    assert.match(proofs.issueRecipeProof(owner,meal,ordinary),/^v2\./);
    assert.equal(proofs.resolveRecipeProof(owner,olderWeek.recipeProof,olderWeek).mode,"pantry-and-store");
  });
  const another={...meal,ingredients:[{name:"Cooked chickpeas",amount:"1 cup"}]};
  assert.equal(proofs.resolveRecipeProof(owner,olderWeek.recipeProof,another),null);
  assert.equal(proofs.resolveRecipeProof("user:someone-else",olderWeek.recipeProof,olderWeek),null);
  assert.equal(proofs.resolveRecipeProof(owner,olderWeek.recipeProof,{...olderWeek,servings:3}),null);
  assert.equal(proofs.resolveRecipeProof(owner,olderWeek.recipeProof,{...olderWeek,description:"Replaced notes"}),null);
  assert.equal(proofs.resolveRecipeProof(owner,olderWeek.recipeProof.replace(/^v1/,"wrong"),olderWeek),null);
}));

test("signed source survives removal of job dependencies and current restriction still blocks Cook",()=>withEnv(env,async()=>{
  const f=fixture();
  const proof=f.proofs.issueRecipeProof(owner,meal,ordinary);
  assert.equal((await f.request(meal,{recipeProof:proof})).status,200);
  assert.equal((await f.request(meal,{recipeProof:proof,originalDietaryRestrictions:"No preference, Milk allergy"})).status,422);
  const {writeDiet}=f.load("lib/dietary-safety.ts");
  const unknown=writeDiet("",{allergies:[],preferences:[],customAllergies:"",intolerances:"",medical:"",unknown:"Milk"});
  assert.equal((await f.request(meal,{recipeProof:proof,originalDietaryRestrictions:unknown})).status,422);
  f.revision("restricted");
  assert.equal((await f.request(meal,{recipeProof:proof})).status,422);
  assert.equal(f.calls(),1);
}));

test("foreign, altered, downgraded and unavailable references never send a provider request",()=>withEnv(env,async()=>{
  const f=fixture();
  const proof=f.proofs.issueRecipeProof(owner,meal,{...ordinary,mode:"pantry-only"});
  for(const [dish,extra] of [
    [meal,{recipeProof:proof,recipeMode:"pantry-and-store"}],
    [meal,{recipeProof:proof,pantryOnly:false}],
    [meal,{recipeMode:"pantry-only"}],
    [meal,{pantryPlanId:"an expired generation"}],
    [meal,{generationPlanId:"an expired generation"}],
    [{...meal,ingredients:[{name:"Carrots",amount:"1 g"}]},{recipeProof:proof}],
    [{...meal,servings:3},{recipeProof:proof}],
  ]) assert.equal((await f.request(dish,extra)).status,409);
  f.as("foreign");
  assert.equal((await f.request(meal,{recipeProof:proof})).status,409);
  f.revoke();
  assert.equal((await f.request(meal,{recipeProof:proof})).status,401);
  assert.equal(f.calls(),0);
}));

test("old ordinary/custom content stays usable without a job and gets no provenance",()=>withEnv(env,async()=>{
  const f=fixture();
  const check=await f.request(meal,{verifyHouseholdOnly:true,cachedRecipe:{title:"Custom family recipe",prep_time_minutes:0,ingredients:["250 g Carrots"],steps:["Cook until tender."]}});
  assert.equal(check.status,200);
  assert.equal(f.calls(),0);
  const generated=await f.request();
  assert.equal(generated.status,200);
  assert.equal((await generated.json()).instructionProof,undefined);
}));

test("cache binds content, current household revision and source independently of title",()=>withEnv(env,async()=>{
  const f=fixture(), proof=f.proofs.issueRecipeProof(owner,meal,ordinary);
  const result=await (await f.request(meal,{recipeProof:proof})).json();
  const payload={recipeProof:proof,verifyHouseholdOnly:true,cachedRecipe:result,instructionProof:result.instructionProof};
  assert.equal((await f.request(meal,payload)).status,200);
  assert.equal((await f.request(meal,{...payload,cachedRecipe:{...result,steps:["Add unlisted food."]}})).status,409);
  const sameTitleNewVersion=f.proofs.issueRecipeProof(owner,meal,ordinary);
  assert.equal((await f.request(meal,{...payload,recipeProof:sameTitleNewVersion})).status,409);
  f.revision("updated");
  assert.equal((await f.request(meal,payload)).status,409);
  assert.equal(f.calls(),1);
}));

test("Pantry Only Cook rechecks stock and renders deterministic stew steps without a provider",()=>withEnv({...env,OPENAI_API_KEY:undefined},async()=>{
  const f=fixture();
  const ingredients=[["Cooked chickpeas","1 cup",1,"cup"],["Tomatoes","2 each",2,"each"],["Onions","1 each",1,"each"],["Carrots","1 each",1,"each"],["Garlic","2 clove",2,"clove"],["Olive oil","1 tbsp",1,"tbsp"],["Salt","0.5 tsp",0.5,"tsp"],["Black pepper","0.25 tsp",0.25,"tsp"],["Water","1.5 cup",1.5,"cup"]];
  const stew={...meal,ingredients:ingredients.map(([name,amount])=>({name,amount}))};
  const proof=f.proofs.issueRecipeProof(owner,stew,{...ordinary,mode:"pantry-only"});
  const pantryInventory=ingredients.slice(0,-1).map(([name,,quantity,unit])=>({name,quantity,unit,status:"owned"}));
  assert.equal((await (await f.request(stew,{recipeProof:proof,pantryInventory:[]})).json()).code,"COOK_STOCK_UNCONFIRMED");
  const result=await f.request(stew,{recipeProof:proof,pantryInventory});
  assert.equal(result.status,200);
  const cooked=await result.json();
  assert.equal(cooked.steps.length,6);
  assert.equal(cooked.prep_time_minutes,44);
  assert.equal(cooked.ingredients[0],"1 cup Cooked chickpeas");
  assert.match(cooked.steps[4],/food thermometer/);
  assert.equal(f.calls(),0);
  const unsupported=f.proofs.issueRecipeProof(owner,meal,{...ordinary,mode:"pantry-only"});
  assert.equal((await (await f.request(meal,{recipeProof:unsupported})).json()).code,"COOK_METHOD_UNAVAILABLE");
  assert.equal(f.calls(),0);
}));

test("parallel ordinary replacements issue separate versions and cannot rewrite an original proof",()=>withEnv(env,async()=>{
  const f=fixture();
  const {replacementSource}=f.load("lib/replacement-provenance.ts");
  const request=new Request("http://localhost:3052/api/replace-meal");
  const previous=f.proofs.issueRecipeProof(owner,meal,ordinary);
  const ref={mealTitle:meal.name,mealNotes:meal.description,ingredients:meal.ingredients,servings:meal.servings,recipeProof:previous};
  const prefs={diet:"No preference",householdSize:7,availableEquipment:["Stovetop","Oven"],prepTime:"One hour (60 minutes)"};
  const [first,second]=await Promise.all([replacementSource(request,"synthetic-owner",ref,meal.name,prefs),replacementSource(request,"synthetic-owner",ref,meal.name,prefs)]);
  assert.equal(first.servings,2);
  assert.equal(first.maximumMinutes,45);
  assert.deepEqual(first.availableEquipment,["Stovetop"]);
  const one={...meal,description:"First validated replacement"};
  const two={...meal,description:"Separate replacement"};
  const reproved=first.issue(one);
  assert.notEqual(reproved.recipeProof,second.issue(two).recipeProof);
  assert.equal(f.proofs.resolveRecipeProof(owner,reproved.recipeProof,two),null);
  assert.ok(f.proofs.resolveRecipeProof(owner,previous,meal));
  const pantryRef={...ref,recipeProof:f.proofs.issueRecipeProof(owner,meal,{...ordinary,mode:"pantry-only"})};
  assert.equal((await replacementSource(request,"synthetic-owner",pantryRef,meal.name,prefs)).code,"PANTRY_REPLACEMENT_REQUIRES_PLAN");
}));
