begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table mealcaddie_private.pantry_revisions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0)
);
create table mealcaddie_private.pantry_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  revision integer not null check (revision > 0),
  created_at timestamptz not null default clock_timestamp(),
  command_hash text not null,
  command jsonb,
  changes jsonb,
  check ((command is null) = (changes is null)),
  primary key (user_id, operation_id),
  unique (user_id, revision)
);
create table mealcaddie_private.pantry_purchase_sources (
  user_id uuid not null,
  collection_id text not null check (length(collection_id) between 1 and 400),
  operation_id uuid not null,
  primary key (user_id, collection_id),
  foreign key (user_id, operation_id) references mealcaddie_private.pantry_receipts on delete cascade
);
alter table mealcaddie_private.pantry_revisions enable row level security;
alter table mealcaddie_private.pantry_receipts enable row level security;
alter table mealcaddie_private.pantry_purchase_sources enable row level security;
revoke all on mealcaddie_private.pantry_revisions, mealcaddie_private.pantry_receipts, mealcaddie_private.pantry_purchase_sources from public, anon, authenticated, service_role;

create function mealcaddie_private.require_cloud_inventory(p_owner uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare gate boolean;
begin
  select enabled into gate from public.beta_access_configuration where singleton for share;
  if gate is null or not exists(select 1 from auth.users where id=p_owner and confirmed_at is not null and not coalesce(is_anonymous,false))
    or (gate and not coalesce((mealcaddie_private.product_access(p_owner)->>'allowed')::boolean,false))
    or mealcaddie_private.beta_feature_plan(p_owner) <> 'plus'
  then raise exception using errcode='42501',message='Cloud Pantry requires eligible Plus access.'; end if;
end $$;
revoke all on function mealcaddie_private.require_cloud_inventory(uuid) from public, anon, authenticated, service_role;

create function mealcaddie_private.collect_pantry_state(p_owner uuid, p_operation uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'revision',coalesce((select revision from mealcaddie_private.pantry_revisions where user_id=p_owner),0),
    'entries',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',ingredient_name,'quantity',quantity,'unit',quantity_unit,'status',stock_status)) order by ingredient_name)
      from public.pantry_inventory where user_id=p_owner and (is_owned or stock_status='restock')),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.operation_id,'revision',r.revision,'at',r.created_at,'command',r.command,'changes',r.changes) order by r.revision desc)
      from (select * from mealcaddie_private.pantry_receipts where user_id=p_owner and created_at>=now()-interval '90 days' and command is not null order by revision desc limit 20) r),'[]'::jsonb),
    'receipt',(select jsonb_build_object('id',operation_id,'revision',revision,'at',created_at,'command',command,'changes',changes)
      from mealcaddie_private.pantry_receipts where user_id=p_owner and operation_id=p_operation and created_at>=now()-interval '90 days' and command is not null)
  )
$$;
revoke all on function mealcaddie_private.collect_pantry_state(uuid,uuid) from public, anon, authenticated, service_role;

create function public.mealcaddie_cloud_inventory(p_owner uuid, p_operation uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform mealcaddie_private.require_cloud_inventory(p_owner);
  return mealcaddie_private.collect_pantry_state(p_owner,p_operation);
end $$;
revoke all on function public.mealcaddie_cloud_inventory(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.mealcaddie_cloud_inventory(uuid,uuid) to service_role;

-- Only the authenticated application API can call this function. That API
-- computes conservative identity and quantity conversions from the same revision.
create function public.mealcaddie_commit_inventory(p_owner uuid, p_command jsonb, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  op uuid := (p_command->>'id')::uuid;
  original jsonb;
  previous_hash text;
  previous_date timestamptz;
  submitted_hash text := encode(sha256(convert_to(p_command::text,'UTF8')),'hex');
  current_revision integer;
  action text := p_command->>'kind';
  change jsonb;
  item jsonb;
  affected integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  perform mealcaddie_private.require_cloud_inventory(p_owner);
  select r.command_hash,r.created_at into previous_hash,previous_date from mealcaddie_private.pantry_receipts r where user_id=p_owner and operation_id=op;
  if found then
    if previous_hash is distinct from submitted_hash then raise exception using errcode='23505',message='Operation identifier already used.'; end if;
    if previous_date<now()-interval '90 days' then raise exception using errcode='22023',message='The receipt recovery period ended.'; end if;
    return mealcaddie_private.collect_pantry_state(p_owner,op);
  end if;
  select coalesce((select revision from mealcaddie_private.pantry_revisions where user_id=p_owner),0) into current_revision;
  if (p_command->>'revision')::integer is distinct from current_revision then raise exception using errcode='40001',message='Inventory revision changed.'; end if;
  if op is null or action is null or action not in ('purchase','correction') or jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes) not between 1 and 40 then raise exception using errcode='22023',message='Invalid inventory operation.'; end if;
  if action='purchase' then
    if jsonb_typeof(p_command->'lines') is distinct from 'array' then raise exception using errcode='22023',message='Invalid purchase rows.'; end if;
    if jsonb_array_length(p_command->'lines') <> jsonb_array_length(p_changes) then raise exception using errcode='22023',message='Invalid purchase rows.'; end if;
  else
    select jsonb_agg(jsonb_build_object('before',c.value->'after','after',c.value->'before') order by c.ordinality)
    into original from mealcaddie_private.pantry_receipts r, lateral jsonb_array_elements(r.changes) with ordinality c
    where r.user_id=p_owner and r.operation_id=(p_command->>'receipt')::uuid and r.revision=current_revision
      and r.created_at>=now()-interval '90 days' and r.command->>'kind'='purchase';
    if original is distinct from p_changes then raise exception using errcode='40001',message='Purchase can no longer be corrected automatically.'; end if;
  end if;

  update mealcaddie_private.pantry_revisions set revision=current_revision+1 where user_id=p_owner;
  if not found then insert into mealcaddie_private.pantry_revisions values(p_owner,current_revision+1); end if;
  update mealcaddie_private.pantry_receipts set command=null,changes=null
    where user_id=p_owner and created_at<now()-interval '90 days' and command is not null;
  insert into mealcaddie_private.pantry_receipts(user_id,operation_id,revision,command_hash,command,changes)
    values(p_owner,op,current_revision+1,submitted_hash,p_command,p_changes);
  if action='purchase' then
    insert into mealcaddie_private.pantry_purchase_sources
      select p_owner,l.value->>'source',op from jsonb_array_elements(p_command->'lines') l;
  end if;
  for change in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(change->'before')='object' then
      delete from public.pantry_inventory where user_id=p_owner and ingredient_name=change->'before'->>'name' and (is_owned or stock_status='restock');
      get diagnostics affected=row_count;
      if affected<>1 then raise exception using errcode='40001',message='Inventory row changed.'; end if;
    end if;
    item:=change->'after';
    if jsonb_typeof(item)='object' then
      insert into public.pantry_inventory(user_id,ingredient_name,quantity,quantity_unit,is_owned,stock_status)
        values(p_owner,item->>'name',(item->>'quantity')::numeric,item->>'unit',true,item->>'status');
    end if;
  end loop;
  if (select count(*) from public.pantry_inventory where user_id=p_owner)>200 then
    raise exception using errcode='22023',message='Pantry capacity reached.';
  end if;
  return mealcaddie_private.collect_pantry_state(p_owner,op);
end $$;
revoke all on function public.mealcaddie_commit_inventory(uuid,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mealcaddie_commit_inventory(uuid,jsonb,jsonb) to service_role;

-- Keep the reviewed Week implementation and its validation. Only these checked
-- façades can now invoke it. Versionless inventory writes must fail during rollback.
alter function public.save_mealcaddie_week(jsonb,jsonb) set schema mealcaddie_private;
revoke all on function mealcaddie_private.save_mealcaddie_week(jsonb,jsonb) from public, anon, authenticated, service_role;
revoke insert, update, delete, truncate on public.pantry_inventory from public, anon, authenticated;

create function public.save_mealcaddie_week(meals jsonb, pantry jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if pantry is not null then raise exception using errcode='40001',message='Reload MealCaddie before saving Pantry.'; end if;
  perform mealcaddie_private.save_mealcaddie_week(meals,null);
end $$;
revoke all on function public.save_mealcaddie_week(jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_mealcaddie_week(jsonb,jsonb) to authenticated;

create function public.save_mealcaddie_week_revision(meals jsonb, pantry jsonb, expected_revision integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid:=auth.uid(); current_revision integer;
begin
  if owner_id is null or not public.beta_product_access_allowed() then raise exception using errcode='42501',message='Active product access required.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
  select coalesce((select revision from mealcaddie_private.pantry_revisions where user_id=owner_id),0) into current_revision;
  if pantry is not null then
    perform mealcaddie_private.require_cloud_inventory(owner_id);
    if expected_revision is distinct from current_revision then raise exception using errcode='40001',message='Pantry changed elsewhere. Refresh before saving your edits.'; end if;
  end if;
  perform mealcaddie_private.save_mealcaddie_week(meals,pantry);
  if pantry is not null then
    current_revision:=current_revision+1;
    insert into mealcaddie_private.pantry_revisions values(owner_id,current_revision) on conflict(user_id) do update set revision=excluded.revision;
    update mealcaddie_private.pantry_receipts set command=null,changes=null
      where user_id=owner_id and created_at<now()-interval '90 days' and command is not null;
  end if;
  return current_revision;
end $$;
revoke all on function public.save_mealcaddie_week_revision(jsonb,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.save_mealcaddie_week_revision(jsonb,jsonb,integer) to authenticated;
commit;
