begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Browser clients save Week via the two reviewed RPCs. Keep owner reads
-- and existing delete flows while closing direct, unversioned writes.
revoke insert, update on public.weekly_menus from public, anon, authenticated;

alter table mealcaddie_private.cooking_sessions add column week_row_id text;

-- Keep the physical Week row reference in the durable claim so later
-- removal of the archived Week row cannot undo the old-client guard.
create function mealcaddie_private.remember_completed_week_row() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update mealcaddie_private.cooking_sessions
  set week_row_id=old.id::text
  where user_id=old.user_id and week_row_id is null
    and occurrence=coalesce(old.recipe_data->>'occurrenceId',old.id::text);
  return new;
end
$$;
revoke all on function mealcaddie_private.remember_completed_week_row() from public, anon, authenticated, service_role;
create trigger remember_completed_week_row after update of status on public.weekly_menus
  for each row when (old.status='active_week' and new.status='archived')
  execute function mealcaddie_private.remember_completed_week_row();

-- An existing local A18 installation might already have completed a Week row.
-- Backfill only when the archived occurrence has exactly one physical match.
update mealcaddie_private.cooking_sessions s
set week_row_id=matched.id
from (
  select user_id,coalesce(recipe_data->>'occurrenceId',id::text) as occurrence,min(id::text) as id
  from public.weekly_menus
  where status='archived'
  group by user_id,coalesce(recipe_data->>'occurrenceId',id::text)
  having count(*)=1
) matched
where s.user_id=matched.user_id and s.occurrence=matched.occurrence;

-- Pre-cooking clients loaded dbId from the Week row but did not preserve the
-- newer occurrence ID. Recognize the archived row belonging to the same
-- completion claim. Explicitly new occurrences may reuse the same recipe.
create or replace function mealcaddie_private.uncooked_week(p_meals jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if jsonb_typeof(p_meals) is distinct from 'array' then return p_meals; end if;
  if exists (
    select 1 from jsonb_array_elements(p_meals) entry(meal)
    join public.weekly_menus w on w.user_id=auth.uid() and w.status='active_week'
      and (w.id::text=entry.meal->'recipe_data'->>'dbId'
        or w.recipe_data->>'occurrenceId'=entry.meal->'recipe_data'->>'occurrenceId')
    where w.recipe_data->>'recipeProof' is not null
      and (nullif(entry.meal->'recipe_data'->>'recipeProof','') is null
        or (w.recipe_data->>'recipeMode' is not null and nullif(entry.meal->'recipe_data'->>'recipeMode','') is null))
  ) then
    raise exception using errcode='40001',message='Reload MealCaddie before saving a verified Week recipe.';
  end if;
  return coalesce((
  select jsonb_agg(entry.meal order by entry.ordinality)
  from jsonb_array_elements(p_meals) with ordinality entry(meal,ordinality)
  where not exists (
    select 1 from mealcaddie_private.cooking_sessions s
    where s.user_id=auth.uid() and s.occurrence is not null and (
      s.occurrence=entry.meal->'recipe_data'->>'occurrenceId'
      or (
        entry.meal->'recipe_data'->>'occurrenceId' is null
        and (
          s.occurrence=entry.meal->'recipe_data'->>'dbId'
          or s.week_row_id=entry.meal->'recipe_data'->>'dbId'
          or exists (
            select 1 from public.weekly_menus w
            where w.user_id=s.user_id and w.status='archived'
              and w.id::text=entry.meal->'recipe_data'->>'dbId'
              and w.recipe_data->>'occurrenceId'=s.occurrence
          )
        )
      )
    )
  )
  ),'[]'::jsonb);
end
$$;
revoke all on function mealcaddie_private.uncooked_week(jsonb) from public, anon, authenticated, service_role;

commit;
