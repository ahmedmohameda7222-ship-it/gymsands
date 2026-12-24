begin;
-- Workload identity is explicit and immutable. Existing personal exercises retain the legacy resistance model.
alter table public.user_custom_exercises add column workload_model text not null default 'resistance_sets'
  check(workload_model in ('resistance_sets','duration_exposure'));
create or replace function private.protect_custom_exercise_workload_model()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.workload_model is distinct from old.workload_model then
   raise exception 'Personal exercise workload cannot change after identity creation' using errcode='23514';
 end if;
 return new;
end;
$$;
revoke all on function private.protect_custom_exercise_workload_model() from public,anon,authenticated;
create trigger protect_custom_exercise_workload_model before update of workload_model on public.user_custom_exercises
for each row execute function private.protect_custom_exercise_workload_model();
-- Anatomical maps are published for both models, but only resistance mappings enter session workload snapshots.
create or replace function public.create_mcp_custom_exercise_with_workload_atomic(
 p_user_id uuid,p_id uuid,p_name text,p_equipment text,p_instructions text,p_entries jsonb,p_workload_model text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_set uuid;
 v_existing public.user_custom_exercises%rowtype;
 v_entry jsonb;
 v_current jsonb;
begin
 if p_workload_model is null or p_workload_model not in ('resistance_sets','duration_exposure') or p_user_id is null or p_id is null or nullif(btrim(p_name),'') is null or length(p_name)>200
   or nullif(btrim(p_equipment),'') is null or length(p_equipment)>200 or nullif(btrim(p_instructions),'') is null or length(p_instructions)>2000
   or jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) not between 1 and 56
   or not exists(select 1 from jsonb_array_elements(p_entries) m where m->>'role'='primary') then
    raise exception 'Invalid custom exercise or mapping' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || chr(31) || lower(btrim(p_name)), 1));
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into v_existing from public.user_custom_exercises where id=p_id;
 if found then
   if v_existing.user_id is distinct from p_user_id or v_existing.name is distinct from p_name
     or v_existing.equipment is distinct from p_equipment or v_existing.instructions is distinct from p_instructions
     or v_existing.workload_model is distinct from p_workload_model or v_existing.is_global is distinct from false then raise exception 'Custom exercise replay mismatch' using errcode='22023'; end if;
   select id into v_set from public.user_custom_exercise_mapping_sets
      where user_id=p_user_id and custom_exercise_id=p_id and schema_version='exercise_muscle_mapping_v2' and status='published';
   select jsonb_agg(jsonb_build_object('muscleId',muscle_id,'role',role,'contribution',contribution,'sideScope',side_scope,'sortOrder',sort_order) order by sort_order)
      into v_current from public.user_custom_exercise_mapping_entries where mapping_set_id=v_set;
   if v_current is distinct from (select jsonb_agg(m order by (m->>'sortOrder')::integer) from jsonb_array_elements(p_entries) m) then
      raise exception 'Custom mapping replay mismatch' using errcode='22023'; end if;
   return jsonb_build_object('exercise_id',p_id,'exercise_name',p_name,'mapping_set_id',v_set,'workload_model',p_workload_model);
 end if;
 if exists(select 1 from public.user_custom_exercises where user_id=p_user_id and is_global is false and lower(btrim(name))=lower(btrim(p_name))) then
   raise exception 'Personal exercise name already exists' using errcode='23505';
 end if;
 insert into public.user_custom_exercises(id,user_id,name,category,target_muscle,equipment,equipment_required,instructions,is_global,workload_model)
 values(p_id,p_user_id,p_name,case when p_workload_model='duration_exposure' then 'Custom timed activity' else 'Custom exercise' end,
   (select string_agg(m->>'muscleId',', ' order by (m->>'sortOrder')::integer) from jsonb_array_elements(p_entries) m where m->>'role'='primary'),
   p_equipment,p_equipment,p_instructions,false,p_workload_model);
 insert into public.user_custom_exercise_mapping_sets(user_id,custom_exercise_id,mapping_version,status,schema_version,checksum)
 values(p_user_id,p_id,1,'draft','exercise_muscle_mapping_v2',repeat('0',64)) returning id into v_set;
 for v_entry in select value from jsonb_array_elements(p_entries) loop
   insert into public.user_custom_exercise_mapping_entries(mapping_set_id,muscle_id,role,contribution,side_scope,sort_order)
   values(v_set,v_entry->>'muscleId',v_entry->>'role',(v_entry->>'contribution')::numeric,v_entry->>'sideScope',(v_entry->>'sortOrder')::integer);
 end loop;
 update public.user_custom_exercise_mapping_sets set checksum=private.user_custom_exercise_mapping_checksum(v_set) where id=v_set;
 perform public.publish_user_custom_exercise_mapping_set(v_set);
 return jsonb_build_object('exercise_id',p_id,'exercise_name',p_name,'mapping_set_id',v_set,'workload_model',p_workload_model);
end;
$$;
revoke all on function public.create_mcp_custom_exercise_with_workload_atomic(uuid,uuid,text,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.create_mcp_custom_exercise_with_workload_atomic(uuid,uuid,text,text,text,jsonb,text) to service_role;
-- Compatibility for callers of the resistance-only RPC; cannot replay a duration identity as resistance.
create or replace function public.create_mcp_custom_exercise_atomic(p_user_id uuid,p_id uuid,p_name text,p_equipment text,p_instructions text,p_entries jsonb)
returns jsonb language sql security definer set search_path='' as $$
 select public.create_mcp_custom_exercise_with_workload_atomic(p_user_id,p_id,p_name,p_equipment,p_instructions,p_entries,'resistance_sets') - 'workload_model'
$$;
create or replace function private.resolve_custom_muscle_mapping(
  p_user_id uuid,
  p_custom_exercise_id uuid,
  p_schema_version text,
  p_at timestamptz
)
returns setof public.user_custom_exercise_mapping_sets
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_schema_version not in ('exercise_muscle_mapping_v1', 'exercise_muscle_mapping_v2') then
    raise exception 'Unsupported muscle mapping schema.' using errcode = '23514';
  end if;
  return query select mapping.*
  from public.user_custom_exercise_mapping_sets mapping
  join public.user_custom_exercises exercise on exercise.id=mapping.custom_exercise_id and exercise.user_id=mapping.user_id
  where exercise.workload_model='resistance_sets' and mapping.user_id = p_user_id
    and mapping.custom_exercise_id = p_custom_exercise_id
    and mapping.schema_version = p_schema_version
    and mapping.status in ('published', 'retired')
    and mapping.published_at <= p_at
    and (mapping.retired_at is null or mapping.retired_at > p_at)
  order by mapping.mapping_version desc, mapping.id
  limit 1;
end
$function$;
revoke all on function private.resolve_custom_muscle_mapping(uuid,uuid,text,timestamptz) from public,anon,authenticated;
commit;
