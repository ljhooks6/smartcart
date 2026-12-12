begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table mealcaddie_private.cooking_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  operation_id uuid not null,
  occurrence text check (length(occurrence) between 1 and 100),
  recipe_version text not null check (length(recipe_version) between 1 and 100),
  primary key (user_id, session_id),
  unique (user_id, occurrence),
  unique (user_id, operation_id),
  foreign key (user_id, operation_id) references mealcaddie_private.pantry_receipts on delete cascade
);
create table mealcaddie_private.prepared_batches (
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null,
  prepared_at timestamptz not null,
  initial_stored integer not null check (initial_stored between 1 and 100),
  remaining integer not null check (remaining>=0 and remaining<=initial_stored),
  details jsonb not null check (jsonb_typeof(details)='object'),
  primary key (user_id,batch_id),
  foreign key (user_id,batch_id) references mealcaddie_private.cooking_sessions(user_id,operation_id) on delete cascade
);
alter table mealcaddie_private.cooking_sessions enable row level security;
alter table mealcaddie_private.prepared_batches enable row level security;
revoke all on mealcaddie_private.cooking_sessions, mealcaddie_private.prepared_batches from public, anon, authenticated, service_role;

alter table mealcaddie_private.pantry_receipts add column prepared_change jsonb;

-- Any A17 or A18 writer that retires a receipt retires its detailed batch
-- change too. Keep the immutable id and hash for replay protection.
create function mealcaddie_private.retire_prepared_change() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.prepared_change := null;
  return new;
end $$;
revoke all on function mealcaddie_private.retire_prepared_change() from public, anon, authenticated, service_role;
create trigger retire_prepared_change before update of command on mealcaddie_private.pantry_receipts
  for each row when (new.command is null and old.command is not null)
  execute function mealcaddie_private.retire_prepared_change();

create function mealcaddie_private.kitchen_state(p_owner uuid,p_operation uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$
select mealcaddie_private.collect_pantry_state(p_owner,p_operation) || jsonb_build_object(
  'kitchen',jsonb_build_object(
    'batches',coalesce((select jsonb_agg(b.details||jsonb_build_object('remaining',b.remaining) order by b.prepared_at desc)
      from mealcaddie_private.prepared_batches b where b.user_id=p_owner and (b.remaining>0 or b.prepared_at>now()-interval '90 days')),'[]'::jsonb),
    'completed',coalesce((select jsonb_agg(occurrence) from mealcaddie_private.cooking_sessions where user_id=p_owner and occurrence is not null),'[]'::jsonb),
    'sessions',coalesce((select jsonb_agg(session_id) from mealcaddie_private.cooking_sessions where user_id=p_owner),'[]'::jsonb)
  ),
  'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.operation_id,'revision',r.revision,'at',r.created_at,'command',r.command,'changes',r.changes,'batch',r.prepared_change) order by r.revision desc)
    from (select * from mealcaddie_private.pantry_receipts where user_id=p_owner and created_at>=now()-interval '90 days' and command is not null order by revision desc limit 20) r),'[]'::jsonb),
  'receipt',(select jsonb_build_object('id',operation_id,'revision',revision,'at',created_at,'command',command,'changes',changes,'batch',prepared_change)
    from mealcaddie_private.pantry_receipts where user_id=p_owner and operation_id=p_operation and created_at>=now()-interval '90 days' and command is not null)
)
$$;
revoke all on function mealcaddie_private.kitchen_state(uuid,uuid) from public, anon, authenticated, service_role;

create function public.mealcaddie_kitchen_inventory(p_owner uuid,p_operation uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform mealcaddie_private.require_cloud_inventory(p_owner);
  return mealcaddie_private.kitchen_state(p_owner,p_operation);
end $$;
revoke all on function public.mealcaddie_kitchen_inventory(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.mealcaddie_kitchen_inventory(uuid,uuid) to service_role;

-- Application-only entry point. The caller has already verified the signed
-- recipe/session and current restrictions. Revisions and physical quantities
-- are checked again under the same owner lock as every A17 writer.
create function public.mealcaddie_commit_kitchen(p_owner uuid,p_command jsonb,p_changes jsonb,p_batch jsonb default null,p_week_source jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  operation uuid := (p_command->>'id')::uuid;
  action text := p_command->>'kind';
  submitted_hash text := encode(sha256(convert_to(p_command::text,'UTF8')),'hex');
  existing mealcaddie_private.pantry_receipts;
  current_revision integer;
  previous jsonb;
  change jsonb;
  stored_batch mealcaddie_private.prepared_batches;
  batch_after jsonb := p_batch->'after';
  occurrence_key text := p_command->'recipe'->>'occurrence';
  portions integer;
  stored integer;
  prepared integer;
  eaten integer;
  discarded integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  perform mealcaddie_private.require_cloud_inventory(p_owner);
  select * into existing from mealcaddie_private.pantry_receipts where user_id=p_owner and operation_id=operation;
  if found then
    if existing.command_hash is distinct from submitted_hash then raise exception using errcode='23505',message='Cooking operation already used.'; end if;
    if existing.created_at<now()-interval '90 days' then raise exception using errcode='22023',message='Recovery period ended.'; end if;
    return mealcaddie_private.kitchen_state(p_owner,operation);
  end if;
  select coalesce((select revision from mealcaddie_private.pantry_revisions where user_id=p_owner),0) into current_revision;
  if (p_command->>'revision')::integer is distinct from current_revision then raise exception using errcode='40001',message='Inventory revision changed.'; end if;
  if operation is null or action is null or action not in ('cook','leftover') or jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes)>50 then raise exception using errcode='22023',message='Invalid cooking operation.'; end if;

  if action='cook' then
    prepared:=(p_command->'yield'->>'prepared')::integer;
    stored:=(p_command->'yield'->>'stored')::integer;
    eaten:=(p_command->'yield'->>'eaten')::integer;
    discarded:=(p_command->'yield'->>'discarded')::integer;
    if prepared is null or stored is null or eaten is null or discarded is null or prepared not between 1 and 100
      or least(stored,eaten,discarded)<0 or stored+eaten+discarded>prepared
      or (stored=0 and p_batch is not null)
      or (stored>0 and ((batch_after->>'id')::uuid is distinct from operation
        or (batch_after->>'initialStored')::integer is distinct from stored
        or (batch_after->>'remaining')::integer is distinct from stored))
    then raise exception using errcode='22023',message='Invalid prepared portions.'; end if;
  else
    portions:=(p_command->>'portions')::integer;
    if jsonb_array_length(p_changes)<>0 or portions is null or portions<1
      or coalesce(p_command->>'action','') not in ('eat','discard','correct') then
      raise exception using errcode='22023',message='Invalid leftover action.'; end if;
    select * into stored_batch from mealcaddie_private.prepared_batches where user_id=p_owner and batch_id=(p_command->>'batch')::uuid;
    if not found or stored_batch.remaining<portions
      or (stored_batch.details||jsonb_build_object('remaining',stored_batch.remaining)) is distinct from p_batch->'before'
      or (stored_batch.details||jsonb_build_object('remaining',stored_batch.remaining-portions)) is distinct from batch_after
    then raise exception using errcode='40001',message='Prepared batch changed.'; end if;
  end if;

  insert into mealcaddie_private.pantry_revisions values (p_owner,current_revision+1)
    on conflict(user_id) do update set revision=excluded.revision;
  update mealcaddie_private.pantry_receipts set command=null,changes=null,prepared_change=null
    where user_id=p_owner and created_at<now()-interval '90 days' and command is not null;
  insert into mealcaddie_private.pantry_receipts(user_id,operation_id,revision,command_hash,command,changes,prepared_change)
    values(p_owner,operation,current_revision+1,submitted_hash,p_command,p_changes,p_batch);
  if action='cook' then
    insert into mealcaddie_private.cooking_sessions(user_id,session_id,operation_id,occurrence,recipe_version)
      values(p_owner,(p_command->>'session')::uuid,operation,occurrence_key,p_command->'recipe'->>'version');
    for change in select value from jsonb_array_elements(p_changes) loop
      select jsonb_strip_nulls(jsonb_build_object('name',ingredient_name,'quantity',quantity,'unit',quantity_unit,'status',stock_status))
      into strict previous from public.pantry_inventory where user_id=p_owner and ingredient_name=change->'before'->>'name' and (is_owned or stock_status='restock');
      if previous is distinct from change->'before' or previous->>'name' is distinct from change->'after'->>'name'
        or previous->>'unit' is distinct from change->'after'->>'unit'
        or (change->'after'->>'quantity')::numeric is null or (change->'after'->>'quantity')::numeric<0
        or (change->'after'->>'quantity')::numeric>(previous->>'quantity')::numeric
      then raise exception using errcode='40001',message='Measured Pantry stock changed.'; end if;
      update public.pantry_inventory set quantity=(change->'after'->>'quantity')::numeric
        where user_id=p_owner and ingredient_name=previous->>'name' and (is_owned or stock_status='restock');
    end loop;
    if stored>0 then
      insert into mealcaddie_private.prepared_batches(user_id,batch_id,prepared_at,initial_stored,remaining,details)
        values(p_owner,operation,(batch_after->>'preparedAt')::timestamptz,stored,stored,batch_after-'remaining');
    end if;
    if occurrence_key is not null then
      update public.weekly_menus set status='archived' where user_id=p_owner and status='active_week'
        and coalesce(recipe_data->>'occurrenceId',id::text)=occurrence_key and recipe_data=p_week_source;
      if not found then raise exception using errcode='40001',message='Saved meal occurrence changed.'; end if;
    end if;
  else
    update mealcaddie_private.prepared_batches set remaining=remaining-portions
      where user_id=p_owner and batch_id=stored_batch.batch_id;
  end if;
  return mealcaddie_private.kitchen_state(p_owner,operation);
end $$;
revoke all on function public.mealcaddie_commit_kitchen(uuid,jsonb,jsonb,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mealcaddie_commit_kitchen(uuid,jsonb,jsonb,jsonb,jsonb) to service_role;

-- Keep using the reviewed Week implementation, including its full access and
-- revision protections, and prevent stale version-aware or legacy snapshots
-- from putting a completed occurrence back into the active week.
create function mealcaddie_private.uncooked_week(p_meals jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
select case when jsonb_typeof(p_meals)='array' then coalesce((
  select jsonb_agg(entry.meal order by entry.ordinality) from jsonb_array_elements(p_meals) with ordinality entry(meal,ordinality)
  where not exists(select 1 from mealcaddie_private.cooking_sessions s where s.user_id=auth.uid() and s.occurrence=entry.meal->'recipe_data'->>'occurrenceId')
),'[]'::jsonb) else p_meals end
$$;
revoke all on function mealcaddie_private.uncooked_week(jsonb) from public, anon, authenticated, service_role;
alter function public.save_mealcaddie_week_revision(jsonb,jsonb,integer) set schema mealcaddie_private;
revoke all on function mealcaddie_private.save_mealcaddie_week_revision(jsonb,jsonb,integer) from public, anon, authenticated, service_role;
create function public.save_mealcaddie_week_revision(meals jsonb,pantry jsonb,expected_revision integer) returns integer
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception using errcode='42501',message='Sign in before saving.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  return mealcaddie_private.save_mealcaddie_week_revision(mealcaddie_private.uncooked_week(meals),pantry,expected_revision);
end $$;
revoke all on function public.save_mealcaddie_week_revision(jsonb,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.save_mealcaddie_week_revision(jsonb,jsonb,integer) to authenticated;
create or replace function public.save_mealcaddie_week(meals jsonb,pantry jsonb default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception using errcode='42501',message='Sign in before saving.'; end if;
  if pantry is not null then raise exception using errcode='40001',message='Reload MealCaddie before saving Pantry.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  perform mealcaddie_private.save_mealcaddie_week(mealcaddie_private.uncooked_week(meals),null);
end $$;
commit;
