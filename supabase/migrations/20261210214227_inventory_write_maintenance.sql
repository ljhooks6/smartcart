begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table mealcaddie_private.inventory_release_control (
  singleton boolean primary key check (singleton),
  paused boolean not null
);
insert into mealcaddie_private.inventory_release_control values (true,false);
alter table mealcaddie_private.inventory_release_control enable row level security;
revoke all on mealcaddie_private.inventory_release_control from public, anon, authenticated, service_role;

create function public.mealcaddie_inventory_writes_paused() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select paused from mealcaddie_private.inventory_release_control where singleton),true)
$$;
revoke all on function public.mealcaddie_inventory_writes_paused() from public, anon, authenticated, service_role;
grant execute on function public.mealcaddie_inventory_writes_paused() to service_role;

-- Share locks permit unrelated owner writes to proceed together. Changing
-- the control row waits for any already-started protected write to finish.
-- Completed-operations replay from the receipt without touching these tables.
create function mealcaddie_private.require_inventory_writes_open() returns trigger
language plpgsql security definer set search_path='' as $$
declare stopped boolean;
begin
  select paused into stopped from mealcaddie_private.inventory_release_control where singleton for share;
  if stopped is distinct from false then
    raise exception using errcode='MC001',message='Inventory or Week updates are temporarily paused.';
  end if;
  return null;
end
$$;
revoke all on function mealcaddie_private.require_inventory_writes_open() from public, anon, authenticated, service_role;

create trigger protect_inventory_revision_writes before insert or update or delete on mealcaddie_private.pantry_revisions
  for each statement execute function mealcaddie_private.require_inventory_writes_open();
create trigger protect_pantry_writes before insert or update or delete on public.pantry_inventory
  for each statement execute function mealcaddie_private.require_inventory_writes_open();
create trigger protect_week_writes before insert or update or delete on public.weekly_menus
  for each statement execute function mealcaddie_private.require_inventory_writes_open();

commit;
