import test from "node:test";
import assert from "node:assert/strict";
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {browser,paid,free,root,server} from "./helpers/beta-onboarding-fixture.mjs";
import {inventoryDatabase} from "./helpers/inventory-postgres-fixture.mjs";
import {loader,withEnv} from "./helpers/load-ts.mjs";

const migration=(name)=>readFileSync(new URL("../supabase/migrations/"+name,import.meta.url),"utf8");
const a18=migration("20261205180000_cooking_and_prepared_batches.sql");
const a19=migration("20261210210000_guard_legacy_week_completion.sql");
const cases=loader();
const {prepareInventoryOperation}=cases("lib/inventory-transactions.ts");
const roles=(db)=>db.query(`select
  has_table_privilege('authenticated','weekly_menus','insert') as can_insert,
  has_table_privilege('authenticated','weekly_menus','update') as can_update,
  has_table_privilege('authenticated','weekly_menus','delete') as can_delete`);
const stock=[{name:"Carrots",unit:"each",quantity:6,status:"owned"}];
const baseRecipe={name:"Carrot dinner",servings:2,ingredients:[{name:"Carrots",amount:"2 each"}],recipeProof:"opaque-synthetic-fixture",recipeMode:"pantry-only"};
const week=(recipe_data)=>[{meal_title:recipe_data.name,type:"dinner",recipe_data}];
const save=(db,recipe)=>db.query("select save_mealcaddie_week($1,null)",[week(recipe)]);
const active=(db)=>(db.query("select id,recipe_data from weekly_menus where status='active_week'"));
const cook=(revision,recipe,usage=2)=>({
  id:randomUUID(),kind:"cook",revision,session:randomUUID(),
  recipe:{name:recipe.name,version:randomUUID(),servings:2,verified:true,pantryOnly:true,ingredients:recipe.ingredients,
    originalDiet:"",avoid:"",occurrence:recipe.occurrenceId},
  usage:[{index:0,source:"pantry",quantity:usage,unit:"each"}],yield:{prepared:4,eaten:2,stored:2,discarded:0},
  storage:"refrigerated",promptlyStored:true,preparedAt:new Date().toISOString()
});
const read=async(db,id=null)=>(await db.query("select mealcaddie_kitchen_inventory($1,$2) data",[paid,id])).rows[0].data;
async function commit(db,cmd,historicalRow) {
  const state=await read(db);
  const {receipt}=prepareInventoryOperation(state,cmd,new Date().toISOString());
  return (await db.query("select mealcaddie_commit_kitchen($1,$2,$3,$4,$5) data",[paid,cmd,receipt.changes,receipt.batch,historicalRow])).rows[0].data;
}

test("the predecessor snapshot can resurrect a cooked occurrence; the additive guard stops it and still accepts a deliberate new occurrence",async()=>{
  const db=await inventoryDatabase();
  const recipe={...baseRecipe,occurrenceId:randomUUID()};
  try{
    await db.exec(a18);
    await browser(db,paid);await db.query("select save_mealcaddie_week_revision($1,$2,0)",[week(recipe),stock]);
    const oldRow=(await active(db)).rows[0];
    await server(db);await commit(db,cook(1,recipe),recipe);
    const legacy={...recipe,occurrenceId:undefined,dbId:oldRow.id};
    await browser(db,paid);await save(db,legacy);
    assert.equal((await active(db)).rows.length,1,"reproduces the original resurrection");
    // Reset only the synthetic stale Week before rehearsing the corrective migration.
    await root(db);await db.exec("delete from weekly_menus where status='active_week'");
    await db.exec(a19);
    assert.deepEqual((await roles(db)).rows[0],{can_insert:false,can_update:false,can_delete:true});
    await browser(db,paid);await save(db,legacy);
    assert.equal((await active(db)).rows.length,0);
    await assert.rejects(db.query("update weekly_menus set status='active_week' where id=$1",[oldRow.id]),/permission denied/);
    await db.query("delete from weekly_menus where id=$1",[oldRow.id]);
    await save(db,legacy);
    assert.equal((await active(db)).rows.length,0,"removing archived content does not erase the completion claim");
    const newRecipe={...legacy,occurrenceId:randomUUID()};
    await save(db,newRecipe);
    assert.equal((await active(db)).rows[0].recipe_data.occurrenceId,newRecipe.occurrenceId);
    await server(db);
    const result=await read(db);
    assert.equal(result.entries[0].quantity,4);
    assert.equal(result.kitchen.batches.length,1);
  }finally{await db.close();}
});

test("rolling back to a client that strips a verified Week reference fails atomically while legacy Week and other owners retain access",async()=>{
  const db=await inventoryDatabase();
  try{
    await db.exec(a18);await db.exec(a19);
    const recipe={...baseRecipe,occurrenceId:randomUUID()};
    await browser(db,paid);await save(db,recipe);
    const [{id}]=(await active(db)).rows;
    await assert.rejects(save(db,{...recipe,dbId:id,occurrenceId:undefined,recipeProof:undefined,recipeMode:undefined}),/verified Week recipe/);
    assert.equal((await active(db)).rows[0].recipe_data.recipeProof,recipe.recipeProof);
    await browser(db,free);
    assert.equal((await active(db)).rows.length,0);
    await save(db,{name:"Handwritten stew",servings:2,dbId:id});
    assert.equal((await active(db)).rows[0].recipe_data.name,"Handwritten stew");
  }finally{await db.close();}
});

test("interrupted additive migration rolls back DDL and a safe retry preserves the reviewed predecessor",async()=>{
  const db=await inventoryDatabase();
  try{
    await db.exec(a18);
    await assert.rejects(db.exec(a19.replace("commit;","select 1/0;\ncommit;")),/division by zero/);
    await db.exec("rollback");
    assert.deepEqual((await roles(db)).rows[0],{can_insert:true,can_update:true,can_delete:true});
    await db.exec(a19);
    assert.equal((await roles(db)).rows[0].can_update,false);
  }finally{await db.close();}
});

test("synthetic authenticated backup restores original recipe, instruction and cooking proofs after key loss",async()=>{
  const {issueRecipeProof,issueInstructionProof,issueCookingAuthorization,resolveRecipeProof,verifyInstructionProof,
    verifyCookingAuthorization,recipeSigningAvailable,recipeCacheDigest}=cases("lib/recipe-provenance.ts");
  const phrase=randomBytes(32),nonce=randomBytes(12);
  const k1="original:"+randomBytes(32).toString("hex"),k2="active:"+randomBytes(32).toString("hex");
  const keyring=k2+","+k1, owner="user:"+paid;
  const record={name:"Carrot dinner",servings:2,ingredients:baseRecipe.ingredients};
  const preparation={title:record.name,prep_time_minutes:20,ingredients:["2 Carrots"],steps:["Prepare the carrots."]};
  const issued=await withEnv({MEALCADDIE_RECIPE_KEYS:k1},()=>{
    const recipe=issueRecipeProof(owner,record,{origin:"generated",mode:"pantry-and-store",diet:"",avoidIngredients:"",equipment:[],maximumMinutes:30});
    const instructionHash=recipeCacheDigest(recipe,"fixture",preparation);
    const sessionHash=randomBytes(32).toString("base64url");
    return {recipe,instructionHash,sessionHash,instructions:issueInstructionProof(owner,instructionHash),session:issueCookingAuthorization(owner,sessionHash)};
  });
  const check=(expected)=>{
    assert.equal(Boolean(resolveRecipeProof(owner,issued.recipe,record)),expected);
    assert.equal(verifyInstructionProof(owner,issued.instructionHash,issued.instructions),expected);
    assert.equal(verifyCookingAuthorization(owner,issued.sessionHash,issued.session),expected);
    assert.equal(verifyCookingAuthorization("user:"+free,issued.sessionHash,issued.session),false);
  };
  const seal=createCipheriv("aes-256-gcm",phrase,nonce);
  const encrypted=Buffer.concat([seal.update(keyring,"utf8"),seal.final()]);
  const tag=seal.getAuthTag();
  try{
    await withEnv({MEALCADDIE_RECIPE_KEYS:k2},()=>check(false));
    await withEnv({MEALCADDIE_RECIPE_KEYS:"bad configuration"},()=>{assert.equal(recipeSigningAvailable(),false);check(false);});
    const recover=createDecipheriv("aes-256-gcm",phrase,nonce);
    recover.setAuthTag(tag);
    const restored=Buffer.concat([recover.update(encrypted),recover.final()]);
    try{await withEnv({MEALCADDIE_RECIPE_KEYS:restored.toString("utf8")},()=>{
      check(true);
      assert.equal(resolveRecipeProof(owner,issued.recipe,{...record,servings:3}),null);
      assert.match(issueCookingAuthorization(owner,issued.sessionHash),/^active\./);
    });}finally{restored.fill(0);}
  }finally{phrase.fill(0);}
});
