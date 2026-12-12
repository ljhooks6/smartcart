import {createHmac,timingSafeEqual} from "node:crypto";
import {readFileSync} from "node:fs";
import {inventoryDatabase} from "./inventory-postgres-fixture.mjs";
import {root} from "./beta-onboarding-fixture.mjs";

const readSource=(relative)=>readFileSync(new URL("../../"+relative,import.meta.url),"utf8");
export const releaseMigrations=[
  "20261205180000_cooking_and_prepared_batches.sql",
  "20261210210000_guard_legacy_week_completion.sql",
  "20261210214227_inventory_write_maintenance.sql",
];
export async function releaseDatabase() {
  const db=await inventoryDatabase();
  try{
    await root(db);
    for(const name of releaseMigrations) await db.exec(readSource("supabase/migrations/"+name));
    return db;
  }catch(error){await db.close();throw error;}
}

const contentTables=[
  ["archived_meals","user_id"],["pantry_inventory","user_id"],["weekly_menus","user_id"],
  ["custom_groceries","user_id"],["user_sessions","user_id"],["profiles","id"],
  ["smartcart_profiles","id"],["beta_preserved_accounts","user_id"],["beta_privacy_requests","user_id"],
];
const policyClasses=["legal","beta","billing"];
function validatePolicy(policy,now) {
  if(!policy || typeof policy!=="object" || !policyClasses.every(k=>["remove","retain-minimal"].includes(policy[k])) ||
     policyClasses.some(k=>policy[k]==="retain-minimal") &&
       (!Number.isFinite(Date.parse(policy.retainUntil)) || Date.parse(policy.retainUntil)<=now))
    throw Error("RETENTION_DECISION_REQUIRED");
  return Object.fromEntries([...policyClasses.map(key=>[key,policy[key]]),["retainUntil",policy.retainUntil??null]]);
}

// This factory always creates its own disposable PostgreSQL instance. No
// generic connection, credential or hosted deletion endpoint is accepted.
export async function createPrivacyErasureRehearsal(recoveryKey,now=()=>Date.now()) {
  if(!Buffer.isBuffer(recoveryKey)||recoveryKey.length!==32) throw Error("SYNTHETIC_RECOVERY_KEY_REQUIRED");
  const db=await releaseDatabase();
  await db.exec(readSource("docs/supabase-generation-jobs.sql"));
  await db.exec(readSource("supabase/migrations/20261022210035_account_username_directory.sql"));
  await db.exec(`
    create schema synthetic_erasure;
    revoke all on schema synthetic_erasure from public,anon,authenticated,service_role;
    create table synthetic_erasure.reviewed (
      subject text primary key,
      request_key uuid not null,
      policy jsonb not null,
      token_until timestamptz not null
    );
    create table synthetic_erasure.sessions (
      user_id uuid references auth.users(id) on delete cascade,
      access_expires_at timestamptz not null
    );
    create table synthetic_erasure.tombstones (
      subject text primary key,
      policy jsonb not null,
      counts jsonb not null
    );
  `);
  const subject=(owner)=>createHmac("sha256",recoveryKey).update("mealcaddie-erasure-v1\0"+owner).digest("hex");
  const sortKeys=record=>Object.entries(record).sort(([left],[right])=>left.localeCompare(right));
  const sign=entry=>createHmac("sha256",recoveryKey).update("mealcaddie-erasure-ledger-v1\0")
    .update(JSON.stringify([entry.subject,sortKeys(entry.policy),sortKeys(entry.counts)])).digest("hex");
  const isOperator=async(tx,adminId)=>{
    const {rows}=await tx.query("select 1 from public.beta_admins where user_id=$1 and revoked_at is null",[adminId]);
    return rows.length===1;
  };
  const count=async(tx,sql,args)=>(await tx.query(sql,args)).rows[0].n;
  async function fence({adminId,owner,requestId,confirmation,policy}) {
    const checked=validatePolicy(policy,now());
    if(adminId===owner || confirmation!==requestId)throw Error("VERIFIED_CONFIRMATION_REQUIRED");
    return db.transaction(async tx=>{
      if(!await isOperator(tx,adminId))throw Error("ADMIN_REQUIRED");
      const fingerprint=subject(owner);
      const done=(await tx.query("select 1 from synthetic_erasure.tombstones where subject=$1",[fingerprint])).rows.length;
      if(done)return "already-complete";
      const existing=(await tx.query("select request_key,policy=$2::jsonb matches from synthetic_erasure.reviewed where subject=$1",[fingerprint,checked])).rows[0];
      if(existing) {
        if(existing.request_key!==requestId || !existing.matches)throw Error("REVIEW_ALREADY_BOUND");
        return "fenced";
      }
      const verified=(await tx.query(`
        select 1 from public.beta_privacy_requests r join auth.users u on u.id=r.user_id
        where r.user_id=$1 and r.request_key=$2 and r.kind='account_deletion' and r.state='reviewing'
          and u.email_confirmed_at is not null and not u.is_anonymous
      `,[owner,requestId])).rows.length;
      if(!verified)throw Error("VERIFIED_REQUEST_REQUIRED");
      const max=(await tx.query("select max(access_expires_at) until from synthetic_erasure.sessions where user_id=$1",[owner])).rows[0].until;
      const tokenUntil=new Date(Math.max(now(),max?Date.parse(max):0)).toISOString();
      await tx.query("insert into synthetic_erasure.reviewed values($1,$2,$3,$4)",[fingerprint,requestId,checked,tokenUntil]);
      await tx.query("delete from synthetic_erasure.sessions where user_id=$1",[owner]);
      await tx.query("update smartcart_generation_jobs set status='failed',lease_until=null where user_id=$1 and status='queued'",[owner]);
      return "fenced";
    });
  }
  async function erase(tx,owner,policy) {
    const user=(await tx.query("select email from auth.users where id=$1",[owner])).rows[0];
    if(!user)return {};
    if(await count(tx,"select count(*)::int n from smartcart_generation_jobs where user_id=$1 and status='running'",[owner]))
      throw Error("WAIT_FOR_OWNER_WORKER");
    if(await count(tx,"select count(*)::int n from smartcart_subscriptions where user_id=$1 and status in ('active','trialing','past_due')",[owner]))
      throw Error("BILLING_OWNER_REVIEW_REQUIRED");
    const counts={};
    if(policy.legal==="retain-minimal")counts.legal=await count(tx,"select count(*)::int n from legal_agreements where user_id=$1",[owner]);
    if(policy.beta==="retain-minimal")counts.beta=await count(tx,"select count(*)::int n from beta_applications where email=$1",[user.email]);
    if(policy.billing==="retain-minimal")counts.billing=await count(tx,"select count(*)::int n from smartcart_subscriptions where user_id=$1",[owner]);
    await tx.query("delete from legal_agreements where user_id=$1",[owner]);
    await tx.query("delete from beta_applications where email=$1",[user.email]);
    await tx.query("delete from smartcart_subscriptions where user_id=$1",[owner]);
    for (const [table,key] of contentTables) await tx.query(`delete from public.${table} where ${key}=$1`,[owner]);
    await tx.query("delete from auth.users where id=$1",[owner]);
    return counts;
  }
  async function execute({adminId,owner,requestId}) {
    if(adminId===owner)throw Error("ADMIN_REQUIRED");
    return db.transaction(async tx=>{
      if(!await isOperator(tx,adminId))throw Error("ADMIN_REQUIRED");
      const fingerprint=subject(owner);
      if((await tx.query("select 1 from synthetic_erasure.tombstones where subject=$1",[fingerprint])).rows.length)
        return "already-complete";
      const review=(await tx.query("select policy,token_until from synthetic_erasure.reviewed where subject=$1 and request_key=$2",[fingerprint,requestId])).rows[0];
      if(!review)throw Error("FENCED_REVIEW_REQUIRED");
      if(Date.parse(review.token_until)>now())throw Error("WAIT_FOR_OLD_ACCESS_TOKENS");
      const counts=await erase(tx,owner,review.policy);
      await tx.query("insert into synthetic_erasure.tombstones values($1,$2,$3)",[fingerprint,review.policy,counts]);
      await tx.query("delete from synthetic_erasure.reviewed where subject=$1",[fingerprint]);
      return "complete";
    });
  }
  async function reconcile(entries) {
    for(const entry of entries) {
      if(!/^[0-9a-f]{64}$/.test(entry.attestation??"") ||
         !timingSafeEqual(Buffer.from(sign(entry),"hex"),Buffer.from(entry.attestation,"hex")))
        throw Error("UNVERIFIED_RECOVERY_LEDGER");
    }
    return db.transaction(async tx=>{
      const bySubject=new Map(entries.map(entry=>[entry.subject,entry]));
      const {rows}=await tx.query("select id from auth.users");
      let erased=0;
      for(const row of rows) {
        const entry=bySubject.get(subject(row.id));
        if(!entry)continue;
        await erase(tx,row.id,entry.policy);
        await tx.query("insert into synthetic_erasure.tombstones values($1,$2,$3) on conflict do nothing",[entry.subject,entry.policy,entry.counts]);
        erased++;
      }
      return erased;
    });
  }
  const tombstones=async()=>(await db.query("select subject,policy,counts from synthetic_erasure.tombstones")).rows
    .map(entry=>({...entry,attestation:sign(entry)}));
  const canOpenSyntheticSession=async(owner)=>(await db.query(`
    select exists(select 1 from auth.users where id=$1 and confirmed_at is not null and not is_anonymous)
      and not exists(select 1 from synthetic_erasure.reviewed where subject=$2) allowed
  `,[owner,subject(owner)])).rows[0].allowed;
  return {db,fence,execute,reconcile,tombstones,canOpenSyntheticSession};
}
