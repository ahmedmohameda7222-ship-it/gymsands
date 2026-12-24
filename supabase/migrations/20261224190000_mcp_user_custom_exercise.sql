begin;
-- Recognize the service-role JWT from both current aggregate claims and legacy claim settings.
create or replace function public.publish_user_custom_exercise_mapping_set(p_mapping_set_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target public.user_custom_exercise_mapping_sets%rowtype;
  expected_checksum text;
  actor_is_admin boolean;
begin
  select * into target
  from public.user_custom_exercise_mapping_sets
  where id = p_mapping_set_id
  for update;
  if not found then raise exception 'Custom mapping set not found.' using errcode = 'P0002'; end if;

  actor_is_admin := coalesce((select private.is_admin()), false)
    or coalesce(current_setting('request.jwt.claim.role', true) = 'service_role', false)
    or coalesce((select auth.role()) = 'service_role', false);
  if not actor_is_admin and (select auth.uid()) is distinct from target.user_id then
    raise exception 'Custom mapping ownership is required.' using errcode = '42501';
  end if;
  if target.status = 'published' then return target.id; end if;
  if target.status <> 'draft' then raise exception 'Only a draft custom mapping can be published.' using errcode = '23514'; end if;

  perform 1
  from public.user_custom_exercises
  where id = target.custom_exercise_id and user_id = target.user_id
  for update;
  if not found then raise exception 'Owned custom exercise not found.' using errcode = '23503'; end if;
  if not exists (select 1 from public.user_custom_exercise_mapping_entries where mapping_set_id = target.id) then
    raise exception 'A published custom mapping requires at least one entry.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.user_custom_exercise_mapping_entries where mapping_set_id = target.id and role = 'primary') then
    raise exception 'A published custom mapping requires at least one primary entry.' using errcode = '23514';
  end if;
  expected_checksum := private.user_custom_exercise_mapping_checksum(target.id);
  if expected_checksum is distinct from target.checksum then
    raise exception 'Custom mapping checksum does not match canonical content.' using errcode = '23514';
  end if;

  update public.user_custom_exercise_mapping_sets
  set status = 'retired', retired_at = now(), updated_at = now()
  where custom_exercise_id = target.custom_exercise_id
    and schema_version = target.schema_version
    and status = 'published'
    and id <> target.id;

  perform set_config('plaivra.muscle_mapping_publication_id', target.id::text, true);
  update public.user_custom_exercise_mapping_sets
  set status = 'published', published_at = now(), retired_at = null, updated_at = now()
  where id = target.id;
  return target.id;
end
$function$;
-- Create a personal exercise and versioned owner mapping together, not a global catalog row.
create or replace function public.create_mcp_custom_exercise_atomic(
 p_user_id uuid,p_id uuid,p_name text,p_equipment text,p_instructions text,p_entries jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_set uuid;
 v_existing public.user_custom_exercises%rowtype;
 v_entry jsonb;
 v_current jsonb;
begin
 if p_user_id is null or p_id is null or nullif(btrim(p_name),'') is null or length(p_name)>200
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
     or v_existing.is_global is distinct from false then raise exception 'Custom exercise replay mismatch' using errcode='22023'; end if;
   select id into v_set from public.user_custom_exercise_mapping_sets
      where user_id=p_user_id and custom_exercise_id=p_id and schema_version='exercise_muscle_mapping_v2' and status='published';
   select jsonb_agg(jsonb_build_object('muscleId',muscle_id,'role',role,'contribution',contribution,'sideScope',side_scope,'sortOrder',sort_order) order by sort_order)
      into v_current from public.user_custom_exercise_mapping_entries where mapping_set_id=v_set;
   if v_current is distinct from (select jsonb_agg(m order by (m->>'sortOrder')::integer) from jsonb_array_elements(p_entries) m) then
      raise exception 'Custom mapping replay mismatch' using errcode='22023'; end if;
   return jsonb_build_object('exercise_id',p_id,'exercise_name',p_name,'mapping_set_id',v_set);
 end if;
 if exists(select 1 from public.user_custom_exercises where user_id=p_user_id and is_global is false and lower(btrim(name))=lower(btrim(p_name))) then
   raise exception 'Personal exercise name already exists' using errcode='23505';
 end if;
 insert into public.user_custom_exercises(id,user_id,name,category,target_muscle,equipment,equipment_required,instructions,is_global)
 values(p_id,p_user_id,p_name,'Custom exercise',
   (select string_agg(m->>'muscleId',', ' order by (m->>'sortOrder')::integer) from jsonb_array_elements(p_entries) m where m->>'role'='primary'),
   p_equipment,p_equipment,p_instructions,false);
 insert into public.user_custom_exercise_mapping_sets(user_id,custom_exercise_id,mapping_version,status,schema_version,checksum)
 values(p_user_id,p_id,1,'draft','exercise_muscle_mapping_v2',repeat('0',64)) returning id into v_set;
 for v_entry in select value from jsonb_array_elements(p_entries) loop
   insert into public.user_custom_exercise_mapping_entries(mapping_set_id,muscle_id,role,contribution,side_scope,sort_order)
   values(v_set,v_entry->>'muscleId',v_entry->>'role',(v_entry->>'contribution')::numeric,v_entry->>'sideScope',(v_entry->>'sortOrder')::integer);
 end loop;
 update public.user_custom_exercise_mapping_sets set checksum=private.user_custom_exercise_mapping_checksum(v_set) where id=v_set;
 perform public.publish_user_custom_exercise_mapping_set(v_set);
 return jsonb_build_object('exercise_id',p_id,'exercise_name',p_name,'mapping_set_id',v_set);
end;
$$;
revoke all on function public.create_mcp_custom_exercise_atomic(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_mcp_custom_exercise_atomic(uuid,uuid,text,text,text,jsonb) to service_role;
-- The existing V2 freeze path invokes this historical helper. Preserve V1 and permit V2 canonical ordering.
create or replace function private.phase3_custom_mapping_entries(p_mapping_set_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_schema_version text; v_entries jsonb;
begin
 select mapping.schema_version into v_schema_version from public.user_custom_exercise_mapping_sets mapping where mapping.id=p_mapping_set_id;
 if not found then raise exception 'Custom mapping set not found.' using errcode='P0002'; end if;
 if v_schema_version not in ('exercise_muscle_mapping_v1','exercise_muscle_mapping_v2') then raise exception 'Unsupported custom mapping schema.' using errcode='23514'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('muscleId',entry.muscle_id,'role',entry.role,'contribution',entry.contribution::double precision,'sideScope',entry.side_scope,'sortOrder',entry.sort_order)
 order by private.muscle_mapping_display_order(v_schema_version,entry.muscle_id),entry.muscle_id),'[]'::jsonb) into v_entries
 from public.user_custom_exercise_mapping_entries entry where entry.mapping_set_id=p_mapping_set_id;
 return v_entries;
end;
$$;
revoke all on function private.phase3_custom_mapping_entries(uuid) from public,anon,authenticated;
commit;
