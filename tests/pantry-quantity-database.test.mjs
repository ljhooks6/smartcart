import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,root,browser,activated,free,plus,paid,admin} from './helpers/beta-onboarding-fixture.mjs';
import {loader,withEnv} from './helpers/load-ts.mjs';
const migration=readFileSync('supabase/migrations/20261019045435_pantry_quantity_accounting.sql','utf8');
async function setup(){const db=await fixture();await root(db);await db.exec(`
 alter table smartcart_subscriptions add column user_id uuid,add column provider text,add column provider_subscription_id text,add column current_period_end timestamptz;
 create table weekly_menus(id uuid primary key default gen_random_uuid(),user_id uuid,meal_title text,type text,recipe_data jsonb,servings_count integer,status text);
 create table custom_groceries(id uuid primary key default gen_random_uuid(),user_id uuid,item_name text);
 create table user_sessions(id uuid primary key default gen_random_uuid(),user_id uuid,weeklymenu jsonb);
 create table profiles(id uuid primary key,dietary_preferences text);
 alter table weekly_menus enable row level security;alter table custom_groceries enable row level security;alter table user_sessions enable row level security;alter table profiles enable row level security;
 create policy own on weekly_menus for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
 grant select,insert,update,delete on weekly_menus to authenticated;
 `);await db.exec(readFileSync('supabase/migrations/20261012222908_public_beta_access_and_agreements.sql','utf8'));return db;}
const save=(db,pantry,meals=[{meal_title:'Synthetic soup',type:'dinner',recipe_data:{servings:2,scheduledDay:'Monday',ingredients:[{name:'Carrot',amount:'3'}]}}])=>db.query('select save_mealcaddie_week($1::jsonb,$2::jsonb)',[JSON.stringify(meals),pantry===null?null:JSON.stringify(pantry)]);
const baseline=async db=>(await db.query(`select (select jsonb_agg(p order by id) from smartcart_profiles p) profiles,(select jsonb_agg(s order by id) from smartcart_subscriptions s) subscriptions,(select jsonb_agg(a order by id) from archived_meals a) vault`)).rows[0];

test('additive migration preserves legacy pantry names, plans, subscriptions and vault content',async()=>{const db=await setup();try{await root(db);await db.query('insert into pantry_inventory(user_id,ingredient_name,is_owned) values($1,$2,true)',[paid,'Custom pantry ingredient']);const before=await baseline(db);await db.exec(migration);assert.deepEqual(await baseline(db),before);const row=(await db.query('select * from pantry_inventory')).rows[0];assert.equal(row.ingredient_name,'Custom pantry ingredient');assert.equal(row.quantity,null);assert.equal(row.stock_status,'owned');assert.equal((await db.query("select prosecdef from pg_proc where oid='save_mealcaddie_week(jsonb,jsonb)'::regprocedure")).rows[0].prosecdef,false);}finally{await db.close();}});

test('Plus quantity save/reload and old-client names roundtrip without erasing measured metadata',async()=>{const db=await setup();try{await db.exec(migration);await browser(db,paid);await save(db,[{name:'Rice',quantity:2,unit:'cup',status:'low'},'Custom spice']);let rows=(await db.query('select * from pantry_inventory order by ingredient_name')).rows;assert.equal(rows.find(r=>r.ingredient_name==='Rice').quantity,'2');assert.equal(rows.find(r=>r.ingredient_name==='Rice').stock_status,'low');await save(db,['Rice','Custom spice']);rows=(await db.query('select * from pantry_inventory order by ingredient_name')).rows;assert.equal(rows.find(r=>r.ingredient_name==='Rice').quantity,'2');assert.equal(rows.find(r=>r.ingredient_name==='Rice').quantity_unit,'cup');assert.equal((await db.query("select recipe_data->>'scheduledDay' as scheduled_day from weekly_menus where status='active_week'")).rows[0].scheduled_day,'Monday');await save(db,null);assert.equal((await db.query('select count(*)::int n from pantry_inventory')).rows[0].n,2);}finally{await db.close();}});

test('Free, anonymous and foreign-owner direct writes cannot bypass pantry entitlements; failed saves are atomic',async()=>{const db=await setup();try{await db.exec(migration);await browser(db,free);await save(db,null);await assert.rejects(save(db,[{name:'Rice',quantity:2,unit:'cup'}]),/requires Plus/);assert.equal((await db.query("select count(*)::int n from weekly_menus where status='active_week'")).rows[0].n,1);await assert.rejects(db.query('insert into pantry_inventory(user_id,ingredient_name,quantity) values($1,$2,2)',[paid,'Spoof']),/account|policy/);await browser(db,paid);await save(db,[{name:'Rice',quantity:2,unit:'cup'}]);await browser(db,free);assert.equal((await db.query('select * from pantry_inventory')).rows.length,0);await root(db);await db.exec('set role anon');await assert.rejects(db.exec("select save_mealcaddie_week('[]',null)"),/permission denied/);}finally{await db.close();}});

test('invalid quantities and object fields fail before content changes; direct table constraints reject bad values',async()=>{const db=await setup();try{await db.exec(migration);await browser(db,paid);await save(db,[{name:'Rice',quantity:2,unit:'cup'}]);for(const entry of [{name:'Rice',quantity:-1},{name:'Rice',quantity:1000001},{name:'Rice',quantity:'2'},{name:'Rice',status:'unlimited'},{name:'Rice',user_id:free},{name:'Rice',unit:'x'.repeat(31)}])await assert.rejects(save(db,[entry]));assert.equal((await db.query('select quantity from pantry_inventory')).rows[0].quantity,'2');assert.equal((await db.query("select count(*)::int n from weekly_menus where status='active_week'")).rows[0].n,1);await assert.rejects(db.exec('update pantry_inventory set quantity=-1'),/constraint/);}finally{await db.close();}});

test('temporary Plus expiry blocks quantity writes, keeps records and stored plans; ten Free Vault slots remain',async()=>{const db=await setup();try{await db.exec(migration);await activated(db,plus,'plus');await browser(db,plus);await save(db,[{name:'Rice',quantity:2,unit:'cup'}]);await root(db);await db.exec("update beta_participations set activated_at=now()-interval '31 days',expires_at=now()-interval '1 second'");await browser(db,plus);assert.equal((await db.query('select count(*)::int n from pantry_inventory')).rows[0].n,1);await assert.rejects(db.exec('update pantry_inventory set quantity=3'),/requires Plus/);await save(db,null);await browser(db,free);for(let n=0;n<10;n++)await db.query('insert into archived_meals(user_id,name) values($1,$2)',[free,'Synthetic '+n]);await assert.rejects(db.query('insert into archived_meals(user_id,name) values($1,$2)',[free,'Eleventh']),/ten vault/);await root(db);assert.equal((await db.query('select plan from smartcart_profiles where id=$1',[plus])).rows[0].plan,'free');assert.equal((await db.query('select plan from smartcart_profiles where id=$1',[admin])).rows[0].plan,'plus');assert.equal((await db.query('select count(*)::int n from smartcart_subscriptions')).rows[0].n,1);}finally{await db.close();}});


test('new save function preserves the existing invitation-only product gate',async()=>{const db=await setup();try{await db.exec(migration);await browser(db,paid);await save(db,[{name:'Rice',quantity:2,unit:'cup'}]);await root(db);const before=await baseline(db);await db.exec('update beta_access_configuration set enabled=true');await browser(db,free);await assert.rejects(save(db,null),/Active beta or preserved product access required/);await browser(db,paid);assert.equal((await db.query('select quantity from pantry_inventory')).rows[0].quantity,'2');await save(db,null);await root(db);assert.deepEqual(await baseline(db),before);}finally{await db.close();}});

test("week and Vault retain signed recipe identity without any generation table, preserving RLS and the original JSON",()=>withEnv({MEALCADDIE_RECIPE_KEYS:"local:"+"d".repeat(64)},async()=>{
 const db=await setup();
 try {
  await root(db);
  await db.exec(migration);
  // The earlier deployed migration adds this existing archive column. The
  // minimal onboarding test fixture initially models its original schema.
  await db.exec("alter table archived_meals add column recipe_data jsonb");
  const meal={name:"Same title",description:"Synthetic dinner",servings:2,ingredients:[{name:"Cooked chickpeas",amount:"1 cup"}]};
  const {issueRecipeProof,resolveRecipeProof}=loader()("lib/recipe-provenance.ts");
  const owner="user:"+paid;
  const recipeProof=issueRecipeProof(owner,meal,{origin:"generated",mode:"pantry-only",diet:"No preference",avoidIngredients:"",equipment:["Stovetop"],maximumMinutes:45});
  const saved={...meal,recipeProof,recipeMode:"pantry-only",scheduledDay:"Monday"};
  await browser(db,paid);
  await save(db,null,[{meal_title:meal.name,type:"dinner",recipe_data:saved}]);
  const week=(await db.query("select recipe_data from weekly_menus")).rows[0].recipe_data;
  await db.query("insert into archived_meals(user_id,name,recipe_data) values($1,$2,$3::jsonb)",[paid,meal.name,JSON.stringify(week)]);
  const vault=(await db.query("select recipe_data from archived_meals")).rows[0].recipe_data;
  assert.deepEqual(vault,saved);
  assert.equal(resolveRecipeProof(owner,vault.recipeProof,vault).mode,"pantry-only");
  assert.equal(resolveRecipeProof("user:"+free,vault.recipeProof,vault),null);
  await browser(db,free);
  assert.equal((await db.query("select recipe_data from archived_meals")).rows.length,0);
  assert.equal((await db.query("select recipe_data from weekly_menus")).rows.length,0);
  await browser(db,paid);
  await db.query("delete from archived_meals where user_id=$1",[paid]);
  await save(db,null,[]);
  assert.equal((await db.query("select recipe_data from archived_meals")).rows.length,0);
  const historical=(await db.query("select recipe_data,status from weekly_menus")).rows[0];
  assert.equal(historical.status,"archived");
  assert.deepEqual(historical.recipe_data,saved);
  await db.query("delete from weekly_menus where user_id=$1",[paid]);
  assert.equal((await db.query("select recipe_data from weekly_menus")).rows.length,0);
 } finally { await db.close(); }
}));
