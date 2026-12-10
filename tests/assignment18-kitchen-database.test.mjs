import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { activated, admin, browser, free, paid, plus, root, server } from "./helpers/beta-onboarding-fixture.mjs";
import { inventoryDatabase } from "./helpers/inventory-postgres-fixture.mjs";
import { loader } from "./helpers/load-ts.mjs";

const {prepareInventoryOperation}=loader()("lib/inventory-transactions.ts");
const migration=readFileSync(new URL("../supabase/migrations/20261205180000_cooking_and_prepared_batches.sql",import.meta.url),"utf8");
const open=async()=>{
  const db=await inventoryDatabase();
  try{await db.exec(migration);return db;}catch(error){await db.close();throw error;}
};
const stock={name:"Carrots",quantity:10,unit:"each",status:"owned"};
const cook=(revision,occurrence)=>({
  id:randomUUID(),kind:"cook",session:randomUUID(),revision,
  recipe:{version:randomUUID(),name:"Carrots for dinner",servings:2,verified:true,pantryOnly:true,
    ingredients:[{name:"Carrots",amount:"2 each"}],originalDiet:"",avoid:"",...(occurrence?{occurrence}:{})},
  usage:[{index:0,source:"pantry",quantity:3,unit:"each"}],yield:{prepared:4,eaten:2,stored:2,discarded:0},
  preparedAt:new Date().toISOString(),storage:"refrigerated",promptlyStored:true,
});
const read=async(db,owner=paid,id=null)=>(await db.query("select mealcaddie_kitchen_inventory($1,$2) data",[owner,id])).rows[0].data;
const save=async(db,meals=[],pantry=[stock],revision=0)=>(await db.query("select save_mealcaddie_week_revision($1,$2,$3) rev",[meals,pantry,revision])).rows[0].rev;
const commit=async(db,command,receipt={},week=null,owner=paid)=>(await db.query("select mealcaddie_commit_kitchen($1,$2,$3,$4,$5) data",
  [owner,command,receipt.changes??[],receipt.batch??null,week])).rows[0].data;
const preview=(state,command)=>prepareInventoryOperation(state,command,new Date().toISOString()).receipt;
const seed=async(db,owner=paid,meals=[])=>{await browser(db,owner);await save(db,meals);await server(db);return read(db,owner);};

test("additive candidate preserves A17 stock, revision and Week; sign-in and normal week saves remain available",async()=>{
  const db=await inventoryDatabase();
  try {
    await browser(db,paid);
    await save(db,[{meal_title:"Existing dinner",type:"dinner",recipe_data:{servings:2}}]);
    await root(db);
    await db.exec(migration);
    await browser(db,paid);
    assert.equal((await db.query("select meal_title from weekly_menus where status='active_week'")).rows[0].meal_title,"Existing dinner");
    await assert.rejects(db.query("select save_mealcaddie_week('[]','[]')"),/Reload MealCaddie/);
    await server(db);
    assert.equal((await read(db)).revision,1);
    assert.deepEqual((await read(db)).entries,[stock]);
    assert.deepEqual((await read(db)).kitchen,{batches:[],completed:[],sessions:[]});
  }finally{await db.close();}
});

test("cooking claims, exact replay, Week completion, stale Week filtering and partial leftover consumption",async()=>{
  const db=await open();
  try{
    const occurrence=randomUUID(),day={occurrenceId:occurrence,name:"Carrots for dinner",servings:2};
    const meal={meal_title:day.name,type:"dinner",recipe_data:day};
    const before=await seed(db,paid,[meal]);
    const command=cook(1,occurrence);
    const first=await commit(db,command,preview(before,command),day);
    assert.equal(first.entries[0].quantity,7);
    assert.equal(first.revision,2);
    assert.deepEqual(first.kitchen.completed,[occurrence]);
    assert.equal(first.kitchen.batches[0].remaining,2);
    assert.deepEqual((await commit(db,command)).receipt,first.receipt);
    assert.deepEqual((await read(db,paid,command.id)).receipt,first.receipt);
    assert.equal((await read(db,admin,command.id)).receipt,null);
    assert.deepEqual((await read(db,admin)).kitchen.batches,[]);
    await assert.rejects(commit(db,{...command,yield:{...command.yield,eaten:1}}),/already used/);
    await browser(db,paid);
    assert.equal((await db.query("select count(*)::int n from weekly_menus where status='active_week'")).rows[0].n,0);
    await db.query("select save_mealcaddie_week($1,null)",[[meal]]);
    assert.equal((await db.query("select count(*)::int n from weekly_menus where status='active_week'")).rows[0].n,0);
    await server(db);
    const consume={id:randomUUID(),revision:2,kind:"leftover",batch:command.id,action:"eat",portions:1};
    const partial=await commit(db,consume,preview(first,consume));
    assert.equal(partial.kitchen.batches[0].remaining,1);
    assert.equal(partial.entries[0].quantity,7);
    assert.deepEqual((await commit(db,consume)).receipt,partial.receipt);
    await assert.rejects(commit(db,{...consume,id:randomUUID()},preview(first,consume)),/revision changed/);
  }finally{await db.close();}
});

test("late malformed batch and changed Week both roll back prior writes",async()=>{
  const db=await open();
  try{
    const occurrence=randomUUID(),day={occurrenceId:occurrence,servings:2};
    const before=await seed(db,paid,[{meal_title:"Dinner",type:"dinner",recipe_data:day}]);
    const command=cook(1,occurrence),bad=preview(before,command);
    bad.batch.after.preparedAt="not-a-timestamp";
    await assert.rejects(commit(db,command,bad,day),/timestamp|date.time/);
    assert.deepEqual(await read(db),before);
    await assert.rejects(commit(db,command,preview(before,command),{...day,servings:4}),/occurrence changed/);
    assert.deepEqual(await read(db),before);
    assert.equal((await commit(db,command,preview(before,command),day)).revision,2);
  }finally{await db.close();}
});

test("direct browser access, other owners and expired Plus cannot access or mutate cloud cooking records",async()=>{
  const db=await open();
  try{
    await activated(db,plus,"plus");
    const before=await seed(db,plus);
    const command=cook(1);
    const first=await commit(db,command,preview(before,command),null,plus);
    assert.equal(first.revision,2);
    await browser(db,plus);
    await assert.rejects(read(db,plus),/permission denied/);
    await assert.rejects(db.exec("select * from mealcaddie_private.prepared_batches"),/permission denied/);
    await assert.rejects(db.exec("delete from mealcaddie_private.cooking_sessions"),/permission denied/);
    await server(db);
    await assert.rejects(read(db,free),/Plus access/);
    const foreign={id:randomUUID(),revision:0,kind:"leftover",batch:command.id,action:"discard",portions:1};
    await assert.rejects(commit(db,foreign,{},null,admin),/batch changed/);
    await root(db);
    await db.exec("update beta_participations set activated_at=now()-interval '2 days',expires_at=now()-interval '1 day'");
    await server(db);
    await assert.rejects(read(db,plus),/Plus access/);
    await root(db);
    assert.equal((await db.query("select remaining from mealcaddie_private.prepared_batches where user_id=$1",[plus])).rows[0].remaining,2);
  }finally{await db.close();}
});

test("receipt details retire through the existing purchase writer and auth deletion cascades cooking data",async()=>{
  const db=await open();
  try{
    const before=await seed(db);
    const command=cook(1);
    await commit(db,command,preview(before,command));
    await root(db);
    await db.query("update mealcaddie_private.pantry_receipts set created_at=now()-interval '91 days' where operation_id=$1",[command.id]);
    await server(db);
    assert.equal((await read(db,paid,command.id)).receipt,null);
    const buy={id:randomUUID(),revision:2,kind:"purchase",lines:[{source:randomUUID(),name:"Carrots",quantity:1,unit:"each"}]};
    await db.query("select mealcaddie_commit_inventory($1,$2,$3)",[paid,buy,preview(await read(db),buy).changes]);
    await root(db);
    assert.deepEqual((await db.query("select command,prepared_change from mealcaddie_private.pantry_receipts where operation_id=$1",[command.id])).rows[0],
      {command:null,prepared_change:null});
    // Clear the fixture's pre-existing non-cascading dependencies first.
    await db.query("delete from pantry_inventory where user_id=$1",[paid]);
    await db.query("delete from beta_preserved_accounts where user_id=$1",[paid]);
    await db.query("delete from auth.users where id=$1",[paid]);
    assert.equal((await db.query("select count(*)::int n from mealcaddie_private.prepared_batches")).rows[0].n,0);
    assert.equal((await db.query("select count(*)::int n from mealcaddie_private.cooking_sessions")).rows[0].n,0);
  }finally{await db.close();}
});
