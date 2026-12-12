import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { activated, admin, browser, free, paid, plus, root, server } from "./helpers/beta-onboarding-fixture.mjs";
import { inventoryDatabase, inventoryMigration } from "./helpers/inventory-postgres-fixture.mjs";
import { loader } from "./helpers/load-ts.mjs";

const {prepareInventoryOperation}=loader()("lib/inventory-transactions.ts");
const stock=(name,quantity,unit)=>({name,quantity,unit,status:"owned"});
const fresh=(revision,name="Carrots",quantity=1,unit="each")=>({id:randomUUID(),revision,kind:"purchase",lines:[{source:randomUUID(),name,quantity,unit}]});
const syntheticMeals=[{meal_title:"Fixture dinner",type:"dinner",recipe_data:{servings:2}}];
const read=async(db,owner=paid,op=null)=>(await db.query("select mealcaddie_cloud_inventory($1,$2) as data",[owner,op])).rows[0].data;
const commit=async(db,owner,cmd,changes)=>(await db.query("select mealcaddie_commit_inventory($1,$2,$3) as data",[owner,cmd,changes])).rows[0].data;
const save=async(db,rev,entries,meals=syntheticMeals)=>(await db.query("select save_mealcaddie_week_revision($1,$2,$3) rev",[meals,entries,rev])).rows[0].rev;
const preview=(state,cmd)=>prepareInventoryOperation(state,cmd,new Date().toISOString()).receipt.changes;

test("migration preserves existing stock and Week; stale predecessor writes cannot overwrite it",async()=>{
 const db=await inventoryDatabase({migrate:false});
 try{
  await browser(db,paid);
  await db.query("select save_mealcaddie_week($1,$2)",[syntheticMeals,[stock("Carrots",2,"each")]]);
  await root(db);
  await db.exec(inventoryMigration);
  await browser(db,paid);
  assert.equal((await db.query("select quantity::int from pantry_inventory")).rows[0].quantity,2);
  await assert.rejects(db.query("select save_mealcaddie_week($1,$2)",[[],[stock("Carrots",9,"each")]]),/Reload MealCaddie/);
  assert.equal((await db.query("select meal_title from weekly_menus where status='active_week'")).rows[0].meal_title,"Fixture dinner");
  await db.query("select save_mealcaddie_week($1,null)",[syntheticMeals]);
  await assert.rejects(db.exec("update pantry_inventory set quantity=27"),/permission denied/);
  await assert.rejects(db.exec("delete from pantry_inventory"),/permission denied/);
  await assert.rejects(db.query("select mealcaddie_cloud_inventory($1)",[admin]),/permission denied/);
  await assert.rejects(db.query("select mealcaddie_commit_inventory($1,'{}','[]')",[paid]),/permission denied/);
  assert.equal(await save(db,0,[stock("Carrots",2,"each")]),1);
  await server(db);
  assert.equal((await read(db)).revision,1);
 }finally{await db.close();}
});

test("atomic commit, changed replay, late response recovery, manual-write conflict and corrective receipt",async()=>{
 const db=await inventoryDatabase();
 try{
  await browser(db,paid);await save(db,0,[stock("Carrots",2,"each")]);await server(db);
  const before=await read(db);
  const cards=fresh(1,"Carrots",5);
  const changes=preview(before,cards);
  const completed=await commit(db,paid,cards,changes);
  assert.equal(completed.revision,2);
  assert.equal(completed.receipt.id,cards.id);
  assert.equal(completed.entries[0].quantity,7);
  assert.deepEqual((await commit(db,paid,cards,[])).receipt,completed.receipt);
  assert.deepEqual((await read(db,paid,cards.id)).receipt,completed.receipt);
  await assert.rejects(commit(db,paid,{...cards,lines:[{...cards.lines[0],quantity:6}]},[]),/already used/);
  const duplicate={...cards,id:randomUUID(),revision:2};
  await assert.rejects(commit(db,paid,duplicate,preview({...completed,receipts:[]},duplicate)),/duplicate key/);
  assert.equal((await read(db)).revision,2);
  const revisionBeforeManual=completed.revision;
  await browser(db,paid);
  await assert.rejects(save(db,1,[stock("Carrots",9,"each")],[]),/changed elsewhere/);
  assert.equal((await db.query("select count(*)::int n from weekly_menus where status='active_week'")).rows[0].n,1);
  await server(db);
  const correction={id:randomUUID(),kind:"correction",revision:2,receipt:cards.id};
  const reverted=await commit(db,paid,correction,preview(completed,correction));
  assert.equal(reverted.entries[0].quantity,2);
  assert.equal(reverted.receipt.command.receipt,cards.id);
  assert.equal(reverted.receipts.length,2);
  await browser(db,paid);await save(db,reverted.revision,[stock("Carrots",3,"each")]);await server(db);
  await assert.rejects(commit(db,paid,{...correction,id:randomUUID(),revision:revisionBeforeManual+2},reverted.receipt.changes),/no longer be corrected/);
  assert.equal((await read(db)).entries[0].quantity,3);
 }finally{await db.close();}
});

test("late constraint failure rolls back earlier pantry rows, receipt, source and revision",async()=>{
 const db=await inventoryDatabase();
 try{
  await browser(db,paid);await save(db,0,[stock("Carrots",2,"each")]);await server(db);
  const before=await read(db);
  const cmd=fresh(1,"Carrots",5);cmd.lines.push(fresh(1,"Tomatoes",2).lines[0]);
  const changes=preview(before,cmd);
  changes[1].after.quantity=-1;
  await assert.rejects(commit(db,paid,cmd,changes),/check constraint/);
  assert.deepEqual(await read(db),before);
  const applied=await commit(db,paid,cmd,preview(before,cmd));
  assert.equal(applied.receipts.length,1);
  assert.equal(applied.entries.length,2);
 }finally{await db.close();}
});

test("owner, direct write, active access and Plus downgrade remain enforced including receipts",async()=>{
 const db=await inventoryDatabase();
 try{
  await activated(db,plus,"plus");
  await browser(db,plus);await save(db,0,[stock("Carrots",2,"each")]);
  await server(db);
  const before=await read(db,plus);
  const cmd=fresh(1);
  await commit(db,plus,cmd,preview(before,cmd));
  assert.equal((await read(db,paid,cmd.id)).receipt,null);
  await assert.rejects(read(db,free,cmd.id),/Plus access/);
  await root(db);
  await db.exec("update beta_participations set activated_at=now()-interval '2 days', expires_at=now()-interval '1 day'");
  await server(db);
  await assert.rejects(read(db,plus),/Plus access/);
  await assert.rejects(commit(db,plus,cmd,[]),/Plus access/);
  await browser(db,plus);
  await assert.rejects(save(db,2,[stock("Carrots",5,"each")]),/Plus access/);
  await db.query("select save_mealcaddie_week($1,null)",[syntheticMeals]);
  await browser(db,free);
  assert.equal((await db.query("select count(*)::int n from pantry_inventory")).rows[0].n,0);
  await assert.rejects(db.exec("select * from mealcaddie_private.pantry_receipts"),/permission denied/);
  await root(db);
  assert.equal((await db.query("select quantity::int from pantry_inventory")).rows[0].quantity,3);
 }finally{await db.close();}
});

test("retention keeps replay protection after pruning expired purchase details",async()=>{
 const db=await inventoryDatabase();
 try{
  await server(db);
  const first=fresh(0);
  await commit(db,paid,first,preview(await read(db),first));
  await root(db);
  await db.exec("update mealcaddie_private.pantry_receipts set created_at=now()-interval '91 days'");
  await server(db);
  assert.equal((await read(db,paid,first.id)).receipt,null);
  await assert.rejects(commit(db,paid,first,[]),/recovery period ended/);
  const second=fresh(1);
  await commit(db,paid,second,preview(await read(db),second));
  await root(db);
  const preserved=(await db.query("select command is null as dropped, length(command_hash) as hash_length from mealcaddie_private.pantry_receipts where operation_id=$1",[first.id])).rows[0];
  assert.deepEqual(preserved,{dropped:true,hash_length:64});
  await server(db);
  const duplicate={...first,id:randomUUID(),revision:2};
  await assert.rejects(commit(db,paid,duplicate,preview(await read(db),duplicate)),/duplicate key/);
  assert.equal((await read(db)).entries[0].quantity,2);
 }finally{await db.close();}
});
