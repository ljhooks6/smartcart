import { readFileSync } from "node:fs";
import { fixture, root } from "./beta-onboarding-fixture.mjs";

const source=(name)=>readFileSync(new URL("../../supabase/migrations/"+name,import.meta.url),"utf8");
export const inventoryMigration=source("20261205160000_transactional_pantry_inventory.sql");
export async function inventoryDatabase({migrate=true}={}) {
  const db=await fixture();
  try {
    await root(db);
    await db.exec(`
      alter table smartcart_subscriptions add column user_id uuid,add column provider text,add column provider_subscription_id text,add column current_period_end timestamptz;
      create table weekly_menus(id uuid primary key default gen_random_uuid(),user_id uuid,meal_title text,type text,recipe_data jsonb,servings_count integer,status text);
      create table custom_groceries(id uuid primary key default gen_random_uuid(),user_id uuid,item_name text);
      create table user_sessions(id uuid primary key default gen_random_uuid(),user_id uuid,weeklymenu jsonb);
      create table profiles(id uuid primary key,dietary_preferences text);
      alter table weekly_menus enable row level security;
      alter table custom_groceries enable row level security;
      alter table user_sessions enable row level security;
      alter table profiles enable row level security;
      create policy own on weekly_menus for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
      grant select,insert,update,delete on weekly_menus to authenticated;
    `);
    await db.exec(source("20261012222908_public_beta_access_and_agreements.sql"));
    await db.exec(source("20261019045435_pantry_quantity_accounting.sql"));
    if(migrate)await db.exec(inventoryMigration);
    return db;
  } catch(error) {await db.close();throw error;}
}
