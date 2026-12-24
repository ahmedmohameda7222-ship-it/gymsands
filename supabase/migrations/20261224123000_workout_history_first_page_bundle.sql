begin;

-- Additive read authority: build the first page and its complete period context
-- from one filtered-root computation. Cursor pages and existing RPCs remain
-- available for older clients. Keep the same security-definer actor boundary.
create or replace function public.get_workout_history_first_page_v1(
  p_user_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_statuses text[],
  p_search text,
  p_workout_types text[],
  p_muscle_ids text[],
  p_exercise_ids text[],
  p_plan_ids uuid[],
  p_progress_only boolean,
  p_sort text,
  p_limit integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_result jsonb;
begin
  perform public.assert_workout_actor(p_user_id);
  if p_sort is null or p_sort not in ('newest','oldest','longest_duration')
     or p_limit is null or p_limit not between 1 and 51 then
    raise exception 'Workout History page request is invalid.' using errcode='22023';
  end if;

  with roots as materialized (
    select * from private.workout_history_filtered_roots_v1(
      p_user_id,p_from,p_to,p_statuses,p_search,p_workout_types,p_muscle_ids,
      p_exercise_ids,p_plan_ids,p_progress_only
    )
  ),
  page as (
    select root.*
    from roots root
    order by
      case when p_sort='longest_duration' then coalesce(root.duration_minutes,-1) end desc,
      case when p_sort='oldest' then root.effective_at end asc,
      case when p_sort='oldest' then root.activity_id end asc,
      root.effective_at desc,root.activity_id desc
    limit p_limit
  ),
  period_context as (
    select
      count(*)::bigint as eligible_workout_count,
      case when count(root.duration_minutes)>0
        then sum(root.duration_minutes)::bigint else null::bigint end as trusted_duration_minutes,
      case when count(*) filter(where root.source_kind='performed')>0
        then sum(root.completed_set_count) filter(where root.source_kind='performed')::bigint
        else null::bigint end as completed_set_count,
      null::numeric as reliable_volume,
      null::bigint as verified_record_count
    from roots root
  )
  select jsonb_build_object(
    'roots',coalesce((
      select jsonb_agg(to_jsonb(item) order by
        case when p_sort='longest_duration' then coalesce(item.duration_minutes,-1) end desc,
        case when p_sort='oldest' then item.effective_at end asc,
        case when p_sort='oldest' then item.activity_id end asc,
        item.effective_at desc,item.activity_id desc
      )
      from page item
    ),'[]'::jsonb),
    'summary',to_jsonb(period_context)
  ) into v_result
  from period_context;
  return v_result;
end;
$function$;

revoke all on function public.get_workout_history_first_page_v1(
  uuid,timestamptz,timestamptz,text[],text,text[],text[],text[],uuid[],boolean,text,integer
) from public,anon;
grant execute on function public.get_workout_history_first_page_v1(
  uuid,timestamptz,timestamptz,text[],text,text[],text[],text[],uuid[],boolean,text,integer
) to authenticated,service_role;

commit;
