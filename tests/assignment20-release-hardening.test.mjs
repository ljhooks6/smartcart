import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {admin,approved,browser,free,paid,root,server,stranger} from "./helpers/beta-onboarding-fixture.mjs";
import {createPrivacyErasureRehearsal,releaseDatabase} from "./helpers/privacy-erasure-rehearsal.mjs";
import {loader} from "./helpers/load-ts.mjs";

const qty=quantity=>({name:"Carrots",quantity,unit:"each",status:"owned"});
const read=async(db,id=null)=>(await db.query("select mealcaddie_kitchen_inventory($1,$2) data",[paid,id])).rows[0].data;
const buy=(revision)=>({kind:"purchase",id:randomUUID(),revision,lines:[{source:randomUUID(),name:"Carrots",unit:"each",quantity:2}]});
const commit=(db,command,before,after)=>db.query("select mealcaddie_commit_inventory($1,$2,$3)",[paid,command,[{before:qty(before),after:qty(after)}]]);
const switchMaintenance=async(db,value)=>{await root(db);await db.query("update mealcaddie_private.inventory_release_control set paused=$1",[value]);};
const {prepareInventoryOperation}=loader()("lib/inventory-transactions.ts");

test("maintenance drains new stock and Week mutations, allows an exact committed receipt replay, and resumes at the same revision",async()=>{
  const db=await releaseDatabase();
  try{
    await browser(db,paid);
    await db.query("select save_mealcaddie_week_revision('[]',$1,0)",[[qty(5)]]);
    const first=buy(1);
    await server(db);
    await commit(db,first,5,7);
    const before=await read(db,first.id);
    await switchMaintenance(db,true);
    await db.query("set role anon");
    await assert.rejects(db.query("select mealcaddie_inventory_writes_paused()"),{code:"42501"});
    await browser(db,paid);
    for(const sql of ["select save_mealcaddie_week('[]',null)","select save_mealcaddie_week_revision('[]',null,2)","delete from weekly_menus where user_id=auth.uid()"])
      await assert.rejects(db.query(sql),{code:"MC001"});
    await server(db);
    assert.equal((await db.query("select mealcaddie_inventory_writes_paused() paused")).rows[0].paused,true);
    assert.deepEqual(await read(db,first.id),before);
    await commit(db,first,5,7);
    await assert.rejects(commit(db,{...first,lines:[{...first.lines[0],quantity:3}]},5,8),{code:"23505"});
    const pending=buy(2);
    await assert.rejects(commit(db,pending,7,9),{code:"MC001"});
    assert.deepEqual(await read(db,first.id),before);
    await switchMaintenance(db,false);
    await server(db);await commit(db,pending,7,9);
    assert.equal((await read(db,pending.id)).entries[0].quantity,9);
  }finally{await db.close();}
});

test("maintenance status is owner-authenticated, uncached and fails closed on missing state",async()=>{
  let owner=paid,value=false,calls=0;
  const route=loader({
    "@/lib/server-membership":{getRequestMembership:async()=>({userId:owner,plan:"free"})},
    "@/lib/supabase-admin":{getSupabaseAdminClient:()=>({rpc:async(name)=>{calls++;assert.equal(name,"mealcaddie_inventory_writes_paused");return {data:value,error:null};}})},
  })("app/api/inventory-release-state/route.ts");
  const request=new Request("http://localhost:3052/api/inventory-release-state");
  assert.deepEqual(await (await route.GET(request)).json(),{paused:false});
  value=true;
  const paused=await route.GET(request);
  assert.equal(paused.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await paused.json(),{paused:true});
  value=null;
  assert.equal((await route.GET(request)).status,503);
  owner=null;
  assert.equal((await route.GET(request)).status,401);
  assert.equal(calls,3);
});

const requestRows=(now)=>({adminId:admin,owner:paid,requestId:randomUUID(),policy:{
  legal:"retain-minimal",beta:"remove",billing:"retain-minimal",retainUntil:new Date(now+3*86400000).toISOString(),
}});
async function seedOwner(lab,now,request) {
  const {db}=lab;
  await approved(db,paid,"plus");
  await root(db);
  await db.query("insert into beta_privacy_requests(user_id,request_key,kind,state) values($1,$2,'account_deletion','reviewing')",[paid,request.requestId]);
  await db.query("insert into legal_agreements values($1,'terms','privacy','safety','beta',true,true,true,true,now())",[paid]);
  await db.query("insert into synthetic_erasure.sessions values($1,$2),($3,$2)",[paid,new Date(now+60_000).toISOString(),free]);
  await db.query("insert into public.archived_meals(user_id,name) values($1,'Synthetic owner recipe'),($2,'Unrelated synthetic recipe')",[paid,free]);
  await db.query("insert into smartcart_subscriptions(id,status,user_id,provider) values(700,'canceled',$1,'synthetic')",[paid]);
  await db.query("insert into smartcart_generation_jobs(owner_key,quota_key,user_id,request_key,input_hash,input,plan,status) values($1,$1,$2,gen_random_uuid(),'fixture','{}','plus','queued'),($1,$1,$2,gen_random_uuid(),'fixture','{}','plus','running')",["user:"+paid,paid]);
  await browser(db,paid);await db.query("select save_mealcaddie_week_revision('[]',$1,0)",[[qty(6)]]);
  await server(db);await commit(db,buy(1),6,8);
  const at=new Date(now).toISOString(),version=randomUUID(),session=randomUUID();
  const cook={kind:"cook",revision:2,id:randomUUID(),session,recipe:{name:"Carrots",servings:2,version,verified:true,pantryOnly:true,
    ingredients:[{name:"Carrots",amount:"2 each"}],originalDiet:"",avoid:""},
  usage:[{index:0,source:"pantry",quantity:2,unit:"each"}],yield:{prepared:2,eaten:1,stored:1,discarded:0},
  preparedAt:at,storage:"refrigerated",promptlyStored:true};
  const preview=prepareInventoryOperation(await read(db),cook,at).receipt;
  await db.query("select mealcaddie_commit_kitchen($1,$2,$3,$4,null)",[paid,cook,preview.changes,preview.batch]);
  await root(db);
}
const n=async(db,sql,values)=>(await db.query(sql,values)).rows[0].n;

test("disposable deletion fences a verified owner, drains old tokens and jobs, handles billing and atomically erases only that account",async()=>{
  let time=Date.now();
  const key=randomBytes(32),lab=await createPrivacyErasureRehearsal(key,()=>time);
  const {db}=lab, request=requestRows(time);
  try{
    await seedOwner(lab,time,request);
    await assert.rejects(lab.fence({...request,confirmation:request.requestId,adminId:stranger}),/ADMIN_REQUIRED/);
    await assert.rejects(lab.fence({...request,confirmation:"wrong"}),/VERIFIED_CONFIRMATION/);
    await assert.rejects(lab.fence({...request,confirmation:request.requestId,policy:{legal:"remove"}}),/RETENTION_DECISION/);
    assert.equal(await lab.canOpenSyntheticSession(paid),true);
    assert.equal(await lab.fence({...request,confirmation:request.requestId}),"fenced");
    assert.equal(await lab.fence({...request,confirmation:request.requestId}),"fenced");
    assert.equal(await n(db,"select count(*)::int n from synthetic_erasure.sessions where user_id=$1",[paid]),0);
    assert.equal(await n(db,"select count(*)::int n from synthetic_erasure.sessions where user_id=$1",[free]),1);
    assert.equal(await lab.canOpenSyntheticSession(paid),false);
    assert.equal(await lab.canOpenSyntheticSession(free),true);
    await assert.rejects(lab.execute(request),/WAIT_FOR_OLD_ACCESS_TOKENS/);
    time+=61_000;
    await assert.rejects(lab.execute(request),/WAIT_FOR_OWNER_WORKER/);
    await db.query("update smartcart_generation_jobs set status='failed' where user_id=$1",[paid]);
    await db.query("update smartcart_subscriptions set status='active' where user_id=$1",[paid]);
    await assert.rejects(lab.execute(request),/BILLING_OWNER_REVIEW/);
    await db.query("update smartcart_subscriptions set status='canceled' where user_id=$1",[paid]);
    await db.exec("create table synthetic_erasure.unknown_dependency (owner uuid references auth.users(id));");
    await db.query("insert into synthetic_erasure.unknown_dependency values($1)",[paid]);
    await assert.rejects(lab.execute(request),{code:"23503"});
    assert.equal(await n(db,"select count(*)::int n from archived_meals where user_id=$1",[paid]),1);
    assert.equal((await lab.tombstones()).length,0);
    await db.query("delete from synthetic_erasure.unknown_dependency where owner=$1",[paid]);
    assert.equal(await lab.execute(request),"complete");
    assert.equal(await lab.execute(request),"already-complete");
    assert.equal(await n(db,"select count(*)::int n from auth.users where id=$1",[paid]),0);
    assert.equal(await n(db,"select count(*)::int n from archived_meals where user_id=$1",[free]),1);
    assert.equal(await n(db,"select count(*)::int n from mealcaddie_private.pantry_receipts where user_id=$1",[paid]),0);
    assert.equal(await n(db,"select count(*)::int n from mealcaddie_private.prepared_batches where user_id=$1",[paid]),0);
    assert.equal(await n(db,"select count(*)::int n from beta_applications where email='paid@example.invalid'"),0);
    const [tombstone]=await lab.tombstones();
    assert.deepEqual(tombstone.counts,{legal:1,billing:1});
    assert.doesNotMatch(JSON.stringify(tombstone),new RegExp(paid));
  }finally{await db.close();key.fill(0);}
});

test("an independently authenticated erasure ledger reconciles a restored predecessor without touching other owners",async()=>{
  const time=Date.now(),key=randomBytes(32),source=await createPrivacyErasureRehearsal(key,()=>time+60000);
  const restored=await createPrivacyErasureRehearsal(key,()=>time+60000);
  const request=requestRows(time);
  try{
    for(const fixture of [source,restored]){
      await root(fixture.db);
      await fixture.db.query("insert into beta_privacy_requests(user_id,request_key,kind,state) values($1,$2,'account_deletion','reviewing')",[paid,request.requestId]);
      await fixture.db.query("insert into archived_meals(user_id,name) values($1,'Old synthetic content'),($2,'Unrelated synthetic content')",[paid,free]);
    }
    await source.fence({...request,confirmation:request.requestId});
    assert.equal(await source.execute(request),"complete");
    const entries=await source.tombstones();
    await assert.rejects(restored.reconcile([{...entries[0],counts:{legal:9}}]),/UNVERIFIED_RECOVERY_LEDGER/);
    assert.equal(await restored.reconcile(entries),1);
    assert.equal(await restored.reconcile(entries),0);
    assert.equal(await n(restored.db,"select count(*)::int n from archived_meals where user_id=$1",[free]),1);
  }finally{await Promise.all([source.db.close(),restored.db.close()]);key.fill(0);}
});
