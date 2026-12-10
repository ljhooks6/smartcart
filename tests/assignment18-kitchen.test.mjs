import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loader } from "./helpers/load-ts.mjs";

const load=loader();
const {emptyInventory,prepareInventoryOperation}=load("lib/inventory-transactions.ts");
const {leftoverStorageHold,supportedRecipeServings}=load("lib/kitchen-transactions.ts");
const {issueCookingAuthorization,verifyCookingAuthorization,issueRecipeProof,resolveRecipeProof}=load("lib/recipe-provenance.ts");
const {deriveGroceryLists}=load("lib/grocery-list.ts");
const now="2026-12-05T17:00:00Z";
const stock=(name,quantity,unit)=>({name,quantity,unit,status:"owned"});
const initial=emptyInventory([stock("Raw chicken breast",500,"g"),stock("Olive oil",4,"tsp"),stock("Carrots",2,"each")]);
const ingredients=[{name:"Raw chicken breast",amount:"300 g"},{name:"Olive oil",amount:"1 tsp"},{name:"Carrots",amount:"1 each"}];
const fresh=(revision=0)=>({
  kind:"cook",id:randomUUID(),session:randomUUID(),revision,recipe:{version:randomUUID(),name:"Sheet pan dinner",servings:2,verified:true,
    pantryOnly:true,ingredients,originalDiet:"",avoid:""},
  usage:[{index:0,source:"pantry",quantity:.35,unit:"kg"},{index:1,source:"pantry",quantity:.5,unit:"tbsp"},{index:2,source:"pantry",quantity:1,unit:"each"}],
  yield:{prepared:4,eaten:2,stored:2,discarded:0},preparedAt:now,storage:"refrigerated",promptlyStored:true,
});
const apply=(state,command,at=now)=>prepareInventoryOperation(state,command,at);
const leftover=(state,batch,action,portions)=>({id:randomUUID(),revision:state.revision,kind:"leftover",batch,action,portions});

test("explicit actual use deducts the full batch, with compatible conversions and unchanged planned servings",()=>{
  const command=fresh();
  assert.equal(supportedRecipeServings(command.recipe,2),true);
  assert.equal(supportedRecipeServings(command.recipe,4),false);
  const {state,receipt}=apply(initial,command);
  assert.deepEqual(state.entries.map(x=>x.quantity),[150,2.5,1]);
  assert.deepEqual(initial.entries.map(x=>x.quantity),[500,4,2]);
  assert.equal(receipt.command.recipe.ingredients[0].amount,"300 g");
  assert.equal(receipt.command.recipe.servings,2);
  assert.equal(receipt.batch.after.prepared,4);
  assert.equal(state.kitchen.batches[0].remaining,2);
  const smaller=fresh(); smaller.usage[0].quantity=.25;
  assert.equal(apply(initial,smaller).state.entries[0].quantity,250);
});

test("unknown or insufficient stock, different forms, invalid units and repeated row indexes fail without mutations",()=>{
  for(const first of [stock("Raw chicken breast",undefined,undefined),stock("Raw chicken breast",200,"g"),stock("Cooked chicken breast",500,"g")]){
    const state=emptyInventory([first,...initial.entries.slice(1)]);
    assert.throws(()=>apply(state,fresh()),/Measure existing|not enough|matching Pantry/);
    assert.equal(state.revision,0);
  }
  for(const badUnit of ["cup","package","pinch"]){
    const command=fresh();command.usage[0].unit=badUnit;
    assert.throws(()=>apply(initial,command),/compatible|Clarify/);
  }
  const command=fresh();
  command.usage[0].quantity=-1;
  assert.throws(()=>apply(initial,command),/actual amount/);
  command.usage[0].index=1;
  command.usage[0].quantity=.5;
  assert.throws(()=>apply(initial,command),/compatible|one actual-use entry/);
});

test("repeated compatible stock references aggregate once and Pantry Only cannot use external stock",()=>{
  const cmd=fresh();
  cmd.recipe.ingredients=[...ingredients,{name:"Carrot",amount:"1 each"}];
  cmd.usage.push({index:3,source:"pantry",quantity:.5,unit:"each"});
  const result=apply(initial,cmd);
  assert.equal(result.state.entries[2].quantity,.5);
  assert.equal(result.receipt.changes.length,3);
  cmd.usage[3].quantity=2;
  assert.throws(()=>apply(initial,cmd),/not enough/);
  cmd.usage[3].source="untracked";
  assert.throws(()=>apply(initial,cmd),/Pantry Only/);
  cmd.recipe.pantryOnly=false;
  assert.equal(apply(initial,cmd).state.entries[2].quantity,1);
});

test("partial and unaccounted yield do not imply an available batch",()=>{
  const cmd=fresh();
  cmd.yield={prepared:4,eaten:2,stored:0,discarded:1};
  delete cmd.storage;cmd.promptlyStored=false;
  assert.equal(apply(initial,cmd).receipt.batch,undefined);
  assert.equal(apply(initial,cmd).state.kitchen.batches.length,0);
  cmd.yield.eaten=4;
  assert.throws(()=>apply(initial,cmd),/cannot exceed/);
});

test("idempotency binds owner inventory, exact operation, session and occurrence but supports a separate batch",()=>{
  const command=fresh();command.recipe.occurrence=randomUUID();
  const once=apply(initial,command);
  assert.deepEqual(apply(once.state,command).receipt,once.receipt);
  assert.throws(()=>apply(once.state,{...command,yield:{...command.yield,eaten:1}}),/already used/);
  assert.throws(()=>apply(once.state,{...command,id:randomUUID(),revision:1}),/already recorded/);
  assert.throws(()=>apply(once.state,{...command,id:randomUUID(),session:randomUUID(),revision:1}),/already recorded/);
  const second={...command,id:randomUUID(),session:randomUUID(),revision:1,recipe:{...command.recipe,occurrence:undefined},
    usage:[{index:0,source:"pantry",quantity:100,unit:"g"},{index:1,source:"unused"},{index:2,source:"unused"}]};
  const twice=apply(once.state,second);
  assert.equal(twice.state.kitchen.batches.length,2);
  assert.notEqual(twice.state.kitchen.batches[0].id,twice.state.kitchen.batches[1].id);
});

test("leftover consumption, downward correction and disposal never deduct raw stock",()=>{
  const {state,receipt}=apply(initial,fresh());
  const id=receipt.batch.after.id;
  assert.throws(()=>apply(state,leftover(state,id,"eat",3)),/still present/);
  const eat=leftover(state,id,"eat",1);
  const first=apply(state,eat);
  assert.equal(first.state.kitchen.batches[0].remaining,1);
  assert.deepEqual(first.receipt.changes,[]);
  assert.deepEqual(first.state.entries,state.entries);
  assert.deepEqual(apply(first.state,eat).receipt,first.receipt);
  assert.throws(()=>apply(first.state,leftover(state,id,"eat",1)),/changed/);
  const corrected=apply(first.state,leftover(first.state,id,"correct",1));
  assert.equal(corrected.state.kitchen.batches[0].remaining,0);
  const discarded=apply(state,leftover(state,id,"discard",2));
  assert.deepEqual(discarded.state.entries,state.entries);
  assert.throws(()=>apply(corrected.state,leftover(corrected.state,id,"eat",1)),/still present/);
  const reversal={id:randomUUID(),revision:state.revision,kind:"correction",receipt:id};
  assert.throws(()=>apply(state,reversal),/no longer|purchase/);
});

test("uncertain or old storage holds consumption without preventing disposal or changing the batch date",()=>{
  const cmd=fresh();cmd.storage="unknown";cmd.promptlyStored=false;
  const unknown=apply(initial,cmd).state;
  assert.match(leftoverStorageHold(unknown.kitchen.batches[0],Date.parse(now)),/uncertain/);
  assert.throws(()=>apply(unknown,leftover(unknown,cmd.id,"eat",1)),/uncertain/);
  assert.equal(apply(unknown,leftover(unknown,cmd.id,"discard",1)).state.kitchen.batches[0].preparedAt,now);
  const cold=fresh();
  const result=apply(initial,cold);
  assert.throws(()=>apply(result.state,leftover(result.state,cold.id,"eat",1),"2026-12-08T17:00:00Z"),/three-day/);
});

test("recipe proof and cooking authorization use distinct domains, exact content and owner binding",()=>{
  const before=process.env.MEALCADDIE_RECIPE_KEYS;
  process.env.MEALCADDIE_RECIPE_KEYS="review:"+"ab".repeat(32);
  try{
    const recipe=fresh().recipe,owner="user:synthetic-owner";
    const proof=issueRecipeProof(owner,recipe,{origin:"generated",mode:"pantry-only",diet:"",avoidIngredients:"",equipment:[],maximumMinutes:30});
    assert.equal(resolveRecipeProof(owner,proof,recipe).mode,"pantry-only");
    assert.equal(resolveRecipeProof(owner,proof,{...recipe,servings:6}),null);
    assert.equal(resolveRecipeProof(owner,proof,{...recipe,ingredients:[...ingredients,{name:"Milk",amount:"1 cup"}]}),null);
    const authorization=issueCookingAuthorization(owner,"A".repeat(43));
    assert.equal(verifyCookingAuthorization(owner,"A".repeat(43),authorization),true);
    assert.equal(verifyCookingAuthorization(owner,"B".repeat(43),authorization),false);
    assert.equal(verifyCookingAuthorization("user:other","A".repeat(43),authorization),false);
    assert.equal(verifyCookingAuthorization(owner,"A".repeat(43),proof),false);
  }finally{
    if(before===undefined)delete process.env.MEALCADDIE_RECIPE_KEYS;
    else process.env.MEALCADDIE_RECIPE_KEYS=before;
  }
});

test("outstanding grocery requirements use future meals only, never leftovers or a completed meal",()=>{
  const {state}=apply(initial,fresh());
  const future={name:"Future carrots",ingredients:[{name:"Carrots",amount:"3 each",price:1}]};
  const result=deriveGroceryLists({weeklyMenu:[future],savedDesserts:[],pantryEntries:state.entries,
    fullyStocked:new Set(),runningLow:new Set(),restock:new Set()});
  assert.match(result.derivedGroceryList[0].shortage_amount,/^2 /);
  assert.doesNotMatch(JSON.stringify(result),/Sheet pan dinner|Raw chicken breast/);
});
