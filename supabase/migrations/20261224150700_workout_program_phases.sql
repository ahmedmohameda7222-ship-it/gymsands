begin;

-- Macro training phases are distinct from the existing V2 within-session phases.
-- Actual plan-day IDs and performed-session history remain the execution authority.
alter table public.user_workout_plans add column program_start_date date;
create table public.user_workout_program_phases (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.user_workout_plans(id) on delete cascade,
  phase_number integer not null check (phase_number between 1 and 16),
  name text not null check (length(btrim(name)) between 1 and 200),
  start_week integer not null check (start_week between 1 and 104),
  duration_weeks integer not null check (duration_weeks between 1 and 104 and start_week+duration_weeks-1<=104),
  start_date date not null,
  min_session_duration_minutes integer check (min_session_duration_minutes between 1 and 1440),
  max_session_duration_minutes integer check (max_session_duration_minutes between 1 and 1440),
  target_rir integer check (target_rir between 0 and 20),
  requires_recovery_approval boolean not null default false,
  state text not null check (state in ('approved','awaiting_recovery')),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_session_duration_minutes is null or max_session_duration_minutes is null or min_session_duration_minutes<=max_session_duration_minutes),
  unique(plan_id,phase_number),
  unique(id,plan_id)
);
alter table public.user_workout_program_phases enable row level security;
create policy workout_program_phases_owner_read on public.user_workout_program_phases for select to authenticated
using (exists(select 1 from public.user_workout_plans p where p.id=plan_id and p.user_id=(select auth.uid())));
revoke all on public.user_workout_program_phases from public,anon,authenticated;
grant select on public.user_workout_program_phases to authenticated;
grant select,insert,update,delete on public.user_workout_program_phases to service_role;
create trigger workout_program_phases_updated_at before update on public.user_workout_program_phases
for each row execute function public.set_updated_at();

alter table public.user_workout_plan_days
  add column program_phase_id uuid,
  add column phase_day_number integer,
  add constraint workout_plan_day_phase_same_plan foreign key(program_phase_id,plan_id) references public.user_workout_program_phases(id,plan_id) deferrable initially deferred,
  add constraint workout_plan_day_phase_number_check check ((program_phase_id is null and phase_day_number is null) or (program_phase_id is not null and phase_day_number between 1 and 7 and weekday is not null));
create unique index workout_program_phase_day_number on public.user_workout_plan_days(program_phase_id,phase_day_number) where program_phase_id is not null and archived_at is null;
create unique index workout_program_phase_weekday on public.user_workout_plan_days(program_phase_id,weekday) where program_phase_id is not null and archived_at is null;

alter table public.user_workout_plan_exercises
  add column target_rir integer check(target_rir between 0 and 20),
  add column duration_seconds integer check(duration_seconds between 1 and 86400),
  add column activity_kind text check(activity_kind in ('warmup','mobility','strength','cardio','cooldown','stretching'));

alter table public.user_workout_sessions
  add column program_phase_id uuid,
  add column phase_week_index integer,
  add constraint scheduled_program_phase_same_plan foreign key(program_phase_id,user_workout_plan_id) references public.user_workout_program_phases(id,plan_id) deferrable initially deferred,
  add constraint scheduled_phase_week_check check ((program_phase_id is null and phase_week_index is null) or (program_phase_id is not null and phase_week_index between 1 and 104));
create unique index scheduled_program_phase_occurrence on public.user_workout_sessions(program_phase_id,phase_week_index,plan_day_id) where program_phase_id is not null;
create index scheduled_program_phase_progress on public.user_workout_sessions(program_phase_id,status,scheduled_date) where program_phase_id is not null;

create table private.workout_program_creation_requests(
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_key text not null check(length(request_key) between 16 and 200),
  plan_id uuid not null references public.user_workout_plans(id) on delete cascade,
  request_payload jsonb not null,
  response_payload jsonb not null,
  primary key(user_id,request_key)
);
revoke all on private.workout_program_creation_requests from public,anon,authenticated,service_role;

-- All new write surfaces are actor-checked atomic RPCs. The private helpers are
-- not callable by application roles independently.
create function private.validate_program_phase(p_phase jsonb) returns integer
language plpgsql set search_path='' as $$
declare v_day jsonb; v_ex jsonb; v_count integer:=0; v_seen text[]:='{}'; v_number integer:=0;
begin
  if jsonb_typeof(p_phase) is distinct from 'object' or length(btrim(coalesce(p_phase->>'name',''))) not between 1 and 200
     or coalesce((p_phase->>'duration_weeks')::integer,0) not between 1 and 104
     or jsonb_typeof(p_phase->'days') is distinct from 'array' or jsonb_array_length(p_phase->'days') not between 1 and 7 then
    raise exception 'Invalid training phase.' using errcode='23514';
  end if;
  if (p_phase->>'target_rir')::integer not between 0 and 20
     or (p_phase->>'min_session_duration_minutes')::integer not between 1 and 1440
     or (p_phase->>'max_session_duration_minutes')::integer not between 1 and 1440
     or (p_phase->>'min_session_duration_minutes')::integer>(p_phase->>'max_session_duration_minutes')::integer then
    raise exception 'Invalid phase intensity or duration.' using errcode='23514';
  end if;
  for v_day in select value from jsonb_array_elements(p_phase->'days') loop
    v_number:=v_number+1;
    if coalesce((v_day->>'day_number')::integer,0)<>v_number or length(btrim(coalesce(v_day->>'day_name',''))) not between 1 and 200
       or coalesce(v_day->>'weekday','') not in ('Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday')
       or v_day->>'weekday'=any(v_seen) or (v_day->>'session_duration_minutes')::integer not between 1 and 1440
       or jsonb_typeof(v_day->'exercises') is distinct from 'array' or jsonb_array_length(v_day->'exercises') not between 1 and 50 then
      raise exception 'Each phase needs numbered days, unique canonical weekdays and activities.' using errcode='23514';
    end if;
    v_seen:=array_append(v_seen,v_day->>'weekday');
    v_count:=v_count+jsonb_array_length(v_day->'exercises');
    for v_ex in select value from jsonb_array_elements(v_day->'exercises') loop
      if length(btrim(coalesce(v_ex->>'exercise_name',''))) not between 1 and 200
         or coalesce(v_ex->>'block_type','strength') not in ('warmup','strength','cardio','cooldown')
         or coalesce((v_ex->>'sets')::integer,0) not between 1 and 50
         or coalesce((v_ex->>'rest_seconds')::integer,-1) not between 0 and 86400
         or (v_ex->>'target_rir')::integer not between 0 and 20
         or (v_ex->>'duration_seconds')::integer not between 1 and 86400 then
        raise exception 'Invalid planned activity prescription.' using errcode='23514';
      end if;
    end loop;
  end loop;
  return v_count;
end; $$;
revoke all on function private.validate_program_phase(jsonb) from public,anon,authenticated,service_role;

create function private.insert_program_phase_days(p_plan_id uuid,p_phase_id uuid,p_phase jsonb) returns void
language plpgsql set search_path='' as $$
declare v_day jsonb; v_ex jsonb; v_day_id uuid; v_seq integer; v_index integer;
begin
  select coalesce(max(day_number),0) into v_seq from public.user_workout_plan_days where plan_id=p_plan_id;
  for v_day in select value from jsonb_array_elements(p_phase->'days') loop
    v_seq:=v_seq+1;
    insert into public.user_workout_plan_days(plan_id,program_phase_id,phase_day_number,day_number,day_name,weekday,focus,notes,session_duration_minutes)
    values(p_plan_id,p_phase_id,(v_day->>'day_number')::integer,v_seq,btrim(v_day->>'day_name'),v_day->>'weekday',
      nullif(v_day->>'focus',''),nullif(v_day->>'notes',''),(v_day->>'session_duration_minutes')::integer)
    returning id into v_day_id;
    v_index:=0;
    for v_ex in select value from jsonb_array_elements(v_day->'exercises') loop
      v_index:=v_index+1;
      insert into public.user_workout_plan_exercises(plan_day_id,workout_id,source_workout_id,exercise_name,category,target_muscle,equipment,
        sets,reps,rest_seconds,instructions,exercise_url,video_url,custom_video_url,sort_order,order_index,block_type,weight,tempo,notes,target_rir,duration_seconds,activity_kind)
      values(v_day_id,null,nullif(v_ex->>'source_workout_id',''),btrim(v_ex->>'exercise_name'),nullif(v_ex->>'category',''),
        nullif(v_ex->>'target_muscle',''),nullif(v_ex->>'equipment',''),(v_ex->>'sets')::integer,case when v_ex->>'duration_seconds' is not null then null else coalesce(nullif(v_ex->>'reps',''),'8-12') end,(v_ex->>'rest_seconds')::integer,
        nullif(v_ex->>'instructions',''),nullif(v_ex->>'exercise_url',''),nullif(v_ex->>'video_url',''),nullif(v_ex->>'custom_video_url',''),
        v_index,v_index,coalesce(nullif(v_ex->>'block_type',''),'strength'),nullif(v_ex->>'weight',''),nullif(v_ex->>'tempo',''),nullif(v_ex->>'notes',''),
        coalesce((v_ex->>'target_rir')::integer,case when coalesce(v_ex->>'block_type','strength')='strength' then (p_phase->>'target_rir')::integer end),(v_ex->>'duration_seconds')::integer,nullif(v_ex->>'activity_kind',''));
    end loop;
  end loop;
end; $$;
revoke all on function private.insert_program_phase_days(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function private.program_phase_payload(p_plan_id uuid) returns jsonb
language sql stable set search_path='' as $$
select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('days',coalesce((
  select jsonb_agg(to_jsonb(d)||jsonb_build_object('exercises',coalesce((
    select jsonb_agg(to_jsonb(e) order by e.sort_order,e.id) from public.user_workout_plan_exercises e where e.plan_day_id=d.id and e.archived_at is null),'[]'::jsonb))
    order by d.phase_day_number)
  from public.user_workout_plan_days d where d.program_phase_id=p.id and d.archived_at is null
),'[]'::jsonb)) order by p.phase_number),'[]'::jsonb)
from public.user_workout_program_phases p where p.plan_id=p_plan_id;
$$;
revoke all on function private.program_phase_payload(uuid) from public,anon,authenticated,service_role;

create function private.program_phase_has_history(p_phase_id uuid) returns boolean
language sql stable set search_path='' as $$
select exists(
  select 1 from public.user_workout_sessions s where s.program_phase_id=p_phase_id and
    (s.status<>'scheduled' or s.started_at is not null or s.completed_at is not null or s.skipped_at is not null
     or exists(select 1 from public.workout_sessions ws where ws.scheduled_session_id=s.id)
     or exists(select 1 from public.user_exercise_logs l where l.user_workout_session_id=s.id))
) or exists(select 1 from public.workout_sessions ws join public.user_workout_plan_days d on d.id=ws.plan_day_id where d.program_phase_id=p_phase_id);
$$;
revoke all on function private.program_phase_has_history(uuid) from public,anon,authenticated,service_role;

create function private.sync_workout_program_schedule(p_user_id uuid,p_plan_id uuid,p_from_date date) returns integer
language plpgsql set search_path='' as $$
declare v_phase record;v_day record;v_week integer;v_offset integer;v_date date;v_count integer:=0;v_added integer;v_base integer:=0;v_days integer;
begin
  for v_phase in select * from public.user_workout_program_phases where plan_id=p_plan_id order by phase_number loop
    select count(*) into v_days from public.user_workout_plan_days where program_phase_id=v_phase.id and archived_at is null;
    if v_phase.state='approved' then
      for v_week in 1..v_phase.duration_weeks loop
        for v_day in select * from public.user_workout_plan_days where program_phase_id=v_phase.id and archived_at is null order by phase_day_number loop
          v_offset:=case v_day.weekday when 'Sunday' then 0 when 'Monday' then 1 when 'Tuesday' then 2 when 'Wednesday' then 3 when 'Thursday' then 4 when 'Friday' then 5 when 'Saturday' then 6 end;
          v_date:=v_phase.start_date+(v_week-1)*7+mod(v_offset-extract(dow from v_phase.start_date)::integer+7,7);
          if v_date>=p_from_date then
            insert into public.user_workout_sessions(user_id,user_workout_plan_id,plan_day_id,program_phase_id,phase_week_index,week_index,day_index,session_number,scheduled_date,day_title,status)
            values(p_user_id,p_plan_id,v_day.id,v_phase.id,v_week,v_phase.start_week+v_week-1,v_day.phase_day_number,
              v_base+(v_week-1)*v_days+v_day.phase_day_number,v_date,v_day.day_name,'scheduled')
            on conflict(user_workout_plan_id,week_index,day_index) do nothing;
            get diagnostics v_added=row_count;
            v_count:=v_count+v_added;
          end if;
        end loop;
      end loop;
    end if;
    v_base:=v_base+v_phase.duration_weeks*v_days;
  end loop;
  return v_count;
end; $$;
revoke all on function private.sync_workout_program_schedule(uuid,uuid,date) from public,anon,authenticated,service_role;

create function public.activate_workout_program_atomic(p_user_id uuid,p_plan_id uuid,p_schedule_start_date date,p_expected_updated_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_plan public.user_workout_plans%rowtype;v_delta integer;v_count integer;
begin
  perform public.assert_workout_actor(p_user_id);
  if p_schedule_start_date is null then raise exception 'Explicit schedule date required.' using errcode='23514';end if;
  perform 1 from public.user_workout_plans where user_id=p_user_id order by id for update;
  select * into v_plan from public.user_workout_plans where id=p_plan_id and user_id=p_user_id for update;
  if not found or v_plan.program_start_date is null then raise exception 'Phased plan not found.' using errcode='P0002';end if;
  if p_expected_updated_at is not null and v_plan.updated_at is distinct from p_expected_updated_at then raise exception 'Workout plan changed.' using errcode='40001';end if;
  v_delta:=p_schedule_start_date-v_plan.program_start_date;
  if exists(select 1 from public.user_workout_program_phases p where p.plan_id=p_plan_id and private.program_phase_has_history(p.id)) then
    -- Reactivation uses the new date as retirement/scheduling boundary, never rewrites program history.
    if p_schedule_start_date<v_plan.program_start_date then raise exception 'Cannot reactivate before the original program start.' using errcode='23514';end if;
    v_delta:=0;
  end if;
  if v_delta<>0 then
    delete from public.user_workout_sessions where user_workout_plan_id=p_plan_id and user_id=p_user_id and status='scheduled';
    update public.user_workout_program_phases set start_date=start_date+v_delta where plan_id=p_plan_id;
  end if;
  -- Same retirement protections as the existing weekly activation owner, never remove an executed session.
  if exists(select 1 from public.user_workout_sessions s where s.user_id=p_user_id and s.user_workout_plan_id<>p_plan_id and s.status='scheduled' and s.scheduled_date>=p_schedule_start_date
    and(s.started_at is not null or s.completed_at is not null or s.skipped_at is not null or exists(select 1 from public.workout_sessions ws where ws.scheduled_session_id=s.id) or exists(select 1 from public.user_exercise_logs l where l.user_workout_session_id=s.id))) then
    raise exception 'A future scheduled session already contains workout history.' using errcode='23503';
  end if;
  delete from public.user_workout_sessions s where s.user_id=p_user_id and s.user_workout_plan_id<>p_plan_id and s.status='scheduled' and s.scheduled_date>=p_schedule_start_date
    and s.started_at is null and s.completed_at is null and s.skipped_at is null
    and not exists(select 1 from public.workout_sessions ws where ws.scheduled_session_id=s.id)
    and not exists(select 1 from public.user_exercise_logs l where l.user_workout_session_id=s.id);
  update public.user_workout_plans set is_active=false,is_default=false where user_id=p_user_id and id<>p_plan_id and(is_active or is_default);
  update public.user_workout_plans set is_active=true,is_default=true,archived_at=null,program_start_date=v_plan.program_start_date+v_delta where id=p_plan_id returning * into v_plan;
  v_count:=private.sync_workout_program_schedule(p_user_id,p_plan_id,p_schedule_start_date);
  return to_jsonb(v_plan)||jsonb_build_object('scheduled_sessions_created',v_count,'phases',private.program_phase_payload(p_plan_id));
end; $$;
revoke all on function public.activate_workout_program_atomic(uuid,uuid,date,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.activate_workout_program_atomic(uuid,uuid,date,timestamptz) to authenticated,service_role;

create function public.create_workout_program_atomic(p_user_id uuid,p_plan jsonb,p_activate boolean,p_schedule_start_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_plan public.user_workout_plans%rowtype;v_phase jsonb;v_phase_id uuid;v_index integer:=0;v_total integer:=0;v_activities integer:=0;v_weeks integer;v_source text;v_blocked boolean:=false;v_count integer:=0;
  v_key text:=nullif(p_plan->>'idempotency_key','');v_request jsonb;v_existing private.workout_program_creation_requests%rowtype;v_response jsonb;
begin
  perform public.assert_workout_actor(p_user_id);
  if v_key is not null then
    if length(v_key) not between 16 and 200 then raise exception 'Invalid creation request key.' using errcode='23514';end if;
    v_request:=jsonb_build_object('plan',p_plan,'activate',p_activate,'start_date',p_schedule_start_date);
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||v_key,0));
    select * into v_existing from private.workout_program_creation_requests where user_id=p_user_id and request_key=v_key;
    if found then
      if v_existing.request_payload is distinct from v_request then raise exception 'Creation request key was reused for different content.' using errcode='23514';end if;
      return v_existing.response_payload;
    end if;
  end if;
  if p_schedule_start_date is null or length(btrim(coalesce(p_plan->>'name',''))) not between 1 and 200
     or jsonb_typeof(p_plan->'phases') is distinct from 'array' or jsonb_array_length(p_plan->'phases') not between 1 and 16 then
    raise exception 'A named phased program and explicit date are required.' using errcode='23514';
  end if;
  v_source:=coalesce(p_plan->>'source','manual');
  if v_source not in ('manual','chatgpt','imported') then raise exception 'Invalid workout source.' using errcode='23514';end if;
  for v_phase in select value from jsonb_array_elements(p_plan->'phases') loop
    v_index:=v_index+1;
    if coalesce((v_phase->>'phase_number')::integer,0)<>v_index or (v_index=1 and coalesce((v_phase->>'requires_recovery_approval')::boolean,false)) then raise exception 'Invalid phase order or recovery gate.' using errcode='23514';end if;
    v_activities:=v_activities+private.validate_program_phase(v_phase);
    v_total:=v_total+(v_phase->>'duration_weeks')::integer;
  end loop;
  if v_total>104 or v_activities>200 or (p_plan->>'duration_weeks')::integer<>v_total then raise exception 'Program duration or activity count is invalid.' using errcode='23514';end if;
  insert into public.user_workout_plans(user_id,name,is_active,is_default,source,goal,description,chatgpt_source,program_duration_weeks,program_start_date)
  values(p_user_id,btrim(p_plan->>'name'),false,false,v_source,nullif(p_plan->>'goal',''),nullif(p_plan->>'description',''),v_source='chatgpt',v_total,p_schedule_start_date)
  returning * into v_plan;
  v_weeks:=0;
  for v_phase in select value from jsonb_array_elements(p_plan->'phases') loop
    v_blocked:=v_blocked or coalesce((v_phase->>'requires_recovery_approval')::boolean,false);
    insert into public.user_workout_program_phases(plan_id,phase_number,name,start_week,duration_weeks,start_date,min_session_duration_minutes,max_session_duration_minutes,target_rir,requires_recovery_approval,state,approved_at)
    values(v_plan.id,(v_phase->>'phase_number')::integer,btrim(v_phase->>'name'),v_weeks+1,(v_phase->>'duration_weeks')::integer,p_schedule_start_date+v_weeks*7,
      (v_phase->>'min_session_duration_minutes')::integer,(v_phase->>'max_session_duration_minutes')::integer,(v_phase->>'target_rir')::integer,
      coalesce((v_phase->>'requires_recovery_approval')::boolean,false),case when v_blocked then 'awaiting_recovery' else 'approved' end,case when v_blocked then null else now() end)
    returning id into v_phase_id;
    perform private.insert_program_phase_days(v_plan.id,v_phase_id,v_phase);
    v_weeks:=v_weeks+(v_phase->>'duration_weeks')::integer;
  end loop;
  if p_activate then
    v_count:=(public.activate_workout_program_atomic(p_user_id,v_plan.id,p_schedule_start_date,null)->>'scheduled_sessions_created')::integer;
    select * into v_plan from public.user_workout_plans where id=v_plan.id;
  end if;
  v_response:=to_jsonb(v_plan)||jsonb_build_object('phases',private.program_phase_payload(v_plan.id),'scheduled_sessions_created',v_count);
  if v_key is not null then insert into private.workout_program_creation_requests(user_id,request_key,plan_id,request_payload,response_payload) values(p_user_id,v_key,v_plan.id,v_request,v_response);end if;
  return v_response;
end; $$;
revoke all on function public.create_workout_program_atomic(uuid,jsonb,boolean,date) from public,anon,authenticated,service_role;
grant execute on function public.create_workout_program_atomic(uuid,jsonb,boolean,date) to authenticated,service_role;

create function public.transition_workout_program_phase_atomic(p_user_id uuid,p_plan_id uuid,p_phase_id uuid,p_action text,p_start_date date,p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_plan public.user_workout_plans%rowtype;v_phase public.user_workout_program_phases%rowtype;v_previous_end date;v_delta integer;v_next record;v_blocked boolean:=false;v_count integer:=0;
begin
  perform public.assert_workout_actor(p_user_id);
  if p_start_date is null or p_expected_updated_at is null or p_action is null or p_action not in ('approve','postpone') then raise exception 'Explicit transition, date and current version required.' using errcode='23514';end if;
  select * into v_plan from public.user_workout_plans where id=p_plan_id and user_id=p_user_id and archived_at is null for update;
  if not found then raise exception 'Phased plan not found.' using errcode='P0002';end if;
  if v_plan.updated_at is distinct from p_expected_updated_at then raise exception 'Workout plan changed.' using errcode='40001';end if;
  select * into v_phase from public.user_workout_program_phases where id=p_phase_id and plan_id=p_plan_id for update;
  if not found or v_phase.phase_number=1 then raise exception 'Only an upcoming later phase can be progressed.' using errcode='23514';end if;
  select max(start_date+duration_weeks*7) into v_previous_end from public.user_workout_program_phases where plan_id=p_plan_id and phase_number<v_phase.phase_number;
  if p_start_date<v_previous_end then raise exception 'Phase cannot overlap earlier phases.' using errcode='23514';end if;
  if p_action='approve' and exists(select 1 from public.user_workout_program_phases where plan_id=p_plan_id and phase_number<v_phase.phase_number and state<>'approved') then
    raise exception 'Earlier pending recovery approval must be resolved first.' using errcode='23514';
  end if;
  if exists(select 1 from public.user_workout_program_phases p where p.plan_id=p_plan_id and p.phase_number>=v_phase.phase_number and private.program_phase_has_history(p.id)) then
    raise exception 'An affected phase already has performed history. Upcoming-phase transition cannot rewrite it.' using errcode='23514';
  end if;
  delete from public.user_workout_sessions s using public.user_workout_program_phases p where s.program_phase_id=p.id and p.plan_id=p_plan_id and p.phase_number>=v_phase.phase_number and s.user_id=p_user_id and s.status='scheduled';
  v_delta:=p_start_date-v_phase.start_date;
  update public.user_workout_program_phases set start_date=start_date+v_delta where plan_id=p_plan_id and phase_number>=v_phase.phase_number;
  update public.user_workout_program_phases set state=case when p_action='approve' then 'approved' else 'awaiting_recovery' end,approved_at=case when p_action='approve' then now() else null end where id=p_phase_id;
  v_blocked:=p_action='postpone';
  for v_next in select id,requires_recovery_approval from public.user_workout_program_phases where plan_id=p_plan_id and phase_number>v_phase.phase_number order by phase_number loop
    v_blocked:=v_blocked or v_next.requires_recovery_approval;
    update public.user_workout_program_phases set state=case when v_blocked then 'awaiting_recovery' else 'approved' end,approved_at=case when v_blocked then null else now() end where id=v_next.id;
  end loop;
  if v_plan.is_active then v_count:=private.sync_workout_program_schedule(p_user_id,p_plan_id,p_start_date);end if;
  update public.user_workout_plans set updated_at=clock_timestamp() where id=p_plan_id returning * into v_plan;
  return to_jsonb(v_plan)||jsonb_build_object('phases',private.program_phase_payload(p_plan_id),'scheduled_sessions_created',v_count);
end; $$;
revoke all on function public.transition_workout_program_phase_atomic(uuid,uuid,uuid,text,date,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.transition_workout_program_phase_atomic(uuid,uuid,uuid,text,date,timestamptz) to authenticated,service_role;

-- Edit an upcoming phase's structured day/exercise template atomically; started phases retain their exact historical template.
create function public.save_workout_program_phase_atomic(p_user_id uuid,p_plan_id uuid,p_phase_id uuid,p_phase jsonb,p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_plan public.user_workout_plans%rowtype;v_phase public.user_workout_program_phases%rowtype;v_count integer;v_total integer;v_new_weeks integer;v_delta integer;v_day_delta integer;
begin
  perform public.assert_workout_actor(p_user_id);
  select * into v_plan from public.user_workout_plans where id=p_plan_id and user_id=p_user_id and archived_at is null for update;
  if not found then raise exception 'Phased plan not found.' using errcode='P0002';end if;
  if p_expected_updated_at is null or v_plan.updated_at is distinct from p_expected_updated_at then raise exception 'Workout plan changed.' using errcode='40001';end if;
  select * into v_phase from public.user_workout_program_phases where id=p_phase_id and plan_id=p_plan_id for update;
  if not found then raise exception 'Training phase not found.' using errcode='P0002';end if;
  if private.program_phase_has_history(p_phase_id) then raise exception 'Started phase template is immutable. Edit an upcoming phase.' using errcode='23514';end if;
  v_count:=private.validate_program_phase(p_phase);
  v_new_weeks:=(p_phase->>'duration_weeks')::integer;
  v_delta:=v_new_weeks-v_phase.duration_weeks;
  v_day_delta:=jsonb_array_length(p_phase->'days')-(select count(*) from public.user_workout_plan_days where program_phase_id=p_phase_id and archived_at is null);
  if v_plan.program_duration_weeks+v_delta not between 1 and 104 then raise exception 'Total duration exceeds 104 weeks.' using errcode='23514';end if;
  if (v_delta<>0 or v_day_delta<>0) and exists(select 1 from public.user_workout_program_phases p where p.plan_id=p_plan_id and p.phase_number>v_phase.phase_number and private.program_phase_has_history(p.id)) then
    raise exception 'Changing phase length or frequency would affect later performed history.' using errcode='23514';
  end if;
  select count(*) into v_total from public.user_workout_plan_exercises e join public.user_workout_plan_days d on d.id=e.plan_day_id where d.plan_id=p_plan_id and d.program_phase_id<>p_phase_id and d.archived_at is null and e.archived_at is null;
  if v_total+v_count>200 then raise exception 'Program cannot exceed 200 template activities.' using errcode='23514';end if;
  delete from public.user_workout_sessions s using public.user_workout_program_phases p where s.program_phase_id=p.id and p.plan_id=p_plan_id and s.user_id=p_user_id and s.status='scheduled' and (p.id=p_phase_id or ((v_delta<>0 or v_day_delta<>0) and p.phase_number>v_phase.phase_number));
  if v_delta<>0 then
    update public.user_workout_program_phases set start_week=start_week+v_delta,start_date=start_date+v_delta*7 where plan_id=p_plan_id and phase_number>v_phase.phase_number;
  end if;
  delete from public.user_workout_plan_days where program_phase_id=p_phase_id and plan_id=p_plan_id;
  update public.user_workout_program_phases set name=btrim(p_phase->>'name'),duration_weeks=v_new_weeks,min_session_duration_minutes=(p_phase->>'min_session_duration_minutes')::integer,
    max_session_duration_minutes=(p_phase->>'max_session_duration_minutes')::integer,target_rir=(p_phase->>'target_rir')::integer where id=p_phase_id;
  perform private.insert_program_phase_days(p_plan_id,p_phase_id,p_phase);
  if v_plan.is_active then perform private.sync_workout_program_schedule(p_user_id,p_plan_id,v_phase.start_date);end if;
  update public.user_workout_plans set program_duration_weeks=program_duration_weeks+v_delta,updated_at=clock_timestamp() where id=p_plan_id returning * into v_plan;
  return to_jsonb(v_plan)||jsonb_build_object('phases',private.program_phase_payload(p_plan_id));
end; $$;
revoke all on function public.save_workout_program_phase_atomic(uuid,uuid,uuid,jsonb,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.save_workout_program_phase_atomic(uuid,uuid,uuid,jsonb,timestamptz) to authenticated,service_role;

create or replace function public.duplicate_workout_plan_atomic(
  p_user_id uuid,
  p_plan_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.user_workout_plans%rowtype;
  v_copy public.user_workout_plans%rowtype;
  v_day public.user_workout_plan_days%rowtype;
  v_new_day_id uuid;
  v_phases jsonb;
begin
  perform public.assert_workout_actor(p_user_id);
  select * into v_source
  from public.user_workout_plans
  where id = p_plan_id and user_id = p_user_id
  for share;
  if not found then
    raise exception 'Workout plan not found.' using errcode = 'P0002';
  end if;

  if v_source.program_start_date is not null then
    select jsonb_agg(phase||jsonb_build_object('days',(
      select jsonb_agg(day||jsonb_build_object('day_number',(day->>'phase_day_number')::integer) order by (day->>'phase_day_number')::integer)
      from jsonb_array_elements(phase->'days') day
    )) order by (phase->>'phase_number')::integer) into v_phases
    from jsonb_array_elements(private.program_phase_payload(p_plan_id)) phase;
    return public.create_workout_program_atomic(p_user_id,jsonb_build_object('name',left(v_source.name,195)||' copy','source',v_source.source,'goal',v_source.goal,'description',v_source.description,'duration_weeks',v_source.program_duration_weeks,'phases',v_phases),false,v_source.program_start_date);
  end if;
  insert into public.user_workout_plans (
    user_id, name, is_active, is_default, source, goal, description,
    chatgpt_source, program_duration_weeks, days_per_week, session_duration_minutes
  ) values (
    p_user_id, v_source.name || ' copy', false, false, v_source.source,
    v_source.goal, v_source.description, v_source.chatgpt_source,
    v_source.program_duration_weeks, v_source.days_per_week, v_source.session_duration_minutes
  ) returning * into v_copy;

  for v_day in
    select * from public.user_workout_plan_days
    where plan_id = p_plan_id and archived_at is null
    order by day_number, id
  loop
    insert into public.user_workout_plan_days (
      plan_id, day_number, day_name, focus, weekday, notes, session_duration_minutes
    ) values (
      v_copy.id, v_day.day_number, v_day.day_name, v_day.focus, v_day.weekday,
      v_day.notes, v_day.session_duration_minutes
    ) returning id into v_new_day_id;

    insert into public.user_workout_plan_exercises (
      plan_day_id, workout_id, source_workout_id, exercise_name, category,
      target_muscle, equipment, sets, reps, rest_seconds, instructions,
      exercise_url, video_url, custom_video_url, sort_order, order_index,
      block_type, weight, tempo, notes
    )
    select
      v_new_day_id, workout_id, source_workout_id, exercise_name, category,
      target_muscle, equipment, sets, reps, rest_seconds, instructions,
      exercise_url, video_url, custom_video_url, sort_order, order_index,
      block_type, weight, tempo, notes
    from public.user_workout_plan_exercises
    where plan_day_id = v_day.id and archived_at is null
    order by sort_order, id;
  end loop;

  return to_jsonb(v_copy);
end;
$$;


create or replace function public.activate_workout_plan_atomic(
  p_user_id uuid,
  p_plan_id uuid,
  p_schedule_start_date date,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.user_workout_plans%rowtype;
  v_day record;
  v_duration_weeks integer;
  v_day_count integer;
  v_day_offset integer;
  v_week_index integer;
  v_week_base integer;
  v_session_base integer;
  v_created_count integer := 0;
  v_scheduled_date date;
begin
  perform public.assert_workout_actor(p_user_id);
  if exists (select 1 from public.user_workout_plans where id=p_plan_id and user_id=p_user_id and program_start_date is not null) then
    return public.activate_workout_program_atomic(p_user_id,p_plan_id,p_schedule_start_date,p_expected_updated_at);
  end if;
  if p_schedule_start_date is null then
    raise exception 'An explicit local schedule start date is required.' using errcode = '23514';
  end if;

  -- Every plan row for the owner is locked in a stable order before changing
  -- active flags or schedules. This serializes concurrent activation/delete.
  perform 1
  from public.user_workout_plans
  where user_id = p_user_id
  order by id
  for update;

  select * into v_plan
  from public.user_workout_plans
  where id = p_plan_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Workout plan not found.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is not null and v_plan.updated_at is distinct from p_expected_updated_at then
    raise exception 'Workout plan changed after it was opened.' using errcode = '40001';
  end if;

  select count(*) into v_day_count
  from public.user_workout_plan_days
  where plan_id = p_plan_id and archived_at is null;
  if v_day_count = 0 then
    raise exception 'The active workout plan has no training days.' using errcode = '23514';
  end if;

  -- A row still labelled scheduled but already carrying history must not be
  -- silently deleted or left beside a newly generated duplicate. Fail closed
  -- so production preflight can identify and repair the inconsistent record.
  if exists (
    select 1
    from public.user_workout_sessions s
    where s.user_id = p_user_id
      and s.status = 'scheduled'
      and s.scheduled_date >= p_schedule_start_date
      and (
        s.started_at is not null
        or s.completed_at is not null
        or s.skipped_at is not null
        or exists (
          select 1 from public.workout_sessions ws
          where ws.scheduled_session_id = s.id
        )
        or exists (
          select 1 from public.user_exercise_logs l
          where l.user_workout_session_id = s.id
        )
      )
  ) then
    raise exception 'A future scheduled session already contains workout history. Review it before replacing the schedule.'
      using errcode = '23503';
  end if;

  -- The explicit date is both the retirement boundary and the first date from
  -- which the replacement schedule may be generated. Started and terminal
  -- sessions are deliberately excluded, regardless of their date.
  delete from public.user_workout_sessions s
  where s.user_id = p_user_id
    and s.status = 'scheduled'
    and s.started_at is null
    and s.completed_at is null
    and s.skipped_at is null
    and s.scheduled_date >= p_schedule_start_date
    and not exists (
      select 1 from public.workout_sessions ws
      where ws.scheduled_session_id = s.id
    )
    and not exists (
      select 1 from public.user_exercise_logs l
      where l.user_workout_session_id = s.id
    );

  update public.user_workout_plans
  set is_active = false, is_default = false
  where user_id = p_user_id
    and id <> p_plan_id
    and (is_active = true or is_default = true);

  update public.user_workout_plans
  set is_active = true, is_default = true, archived_at = null
  where id = p_plan_id and user_id = p_user_id
  returning * into v_plan;

  v_duration_weeks := greatest(1, least(104, coalesce(v_plan.program_duration_weeks, 1)));
  select coalesce(max(week_index), 0), coalesce(max(session_number), 0)
  into v_week_base, v_session_base
  from public.user_workout_sessions
  where user_id = p_user_id and user_workout_plan_id = p_plan_id;

  for v_day in
    select id, day_number, day_name, weekday
    from public.user_workout_plan_days
    where plan_id = p_plan_id and archived_at is null
    order by day_number, id
  loop
    v_day_offset := case v_day.weekday
      when 'Sunday' then 0 when 'Monday' then 1 when 'Tuesday' then 2
      when 'Wednesday' then 3 when 'Thursday' then 4 when 'Friday' then 5
      when 'Saturday' then 6 else mod(v_day.day_number - 1, 7)
    end;
    v_day_offset := mod(v_day_offset - extract(dow from p_schedule_start_date)::integer + 7, 7);

    for v_week_index in 1..v_duration_weeks loop
      v_scheduled_date := p_schedule_start_date + ((v_week_index - 1) * 7 + v_day_offset);
      -- A preserved terminal or started occurrence for this exact plan day and
      -- local date already represents the workout. Do not add a second row.
      if not exists (
        select 1
        from public.user_workout_sessions existing
        where existing.user_id = p_user_id
          and existing.plan_day_id = v_day.id
          and existing.scheduled_date = v_scheduled_date
      ) then
        insert into public.user_workout_sessions (
          user_id, user_workout_plan_id, plan_day_id, week_index, day_index,
          session_number, scheduled_date, day_title, status
        ) values (
          p_user_id, p_plan_id, v_day.id, v_week_base + v_week_index, v_day.day_number,
          v_session_base + (v_week_index - 1) * v_day_count + v_day.day_number,
          v_scheduled_date, v_day.day_name, 'scheduled'
        );
        v_created_count := v_created_count + 1;
      end if;
    end loop;
  end loop;

  return to_jsonb(v_plan) || jsonb_build_object(
    'schedule_start_date', p_schedule_start_date,
    'scheduled_sessions_created', v_created_count
  );
end;
$$;

create or replace function public.save_workout_plan_day_atomic(
  p_user_id uuid,
  p_day_id uuid,
  p_day jsonb,
  p_schedule_start_date date,
  p_expected_updated_at timestamptz default null,
  p_rebuild_schedule boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day public.user_workout_plan_days%rowtype;
  v_plan public.user_workout_plans%rowtype;
  v_exercise record;
  v_exercise_id uuid;
  v_keep_ids uuid[] := '{}'::uuid[];
  v_exercises jsonb;
  v_now timestamptz := clock_timestamp();
  v_duplicate_count integer;
begin
  perform public.assert_workout_actor(p_user_id);
  if p_schedule_start_date is null then
    raise exception 'An explicit local schedule start date is required.' using errcode = '23514';
  end if;

  select p.* into v_plan
  from public.user_workout_plans p
  join public.user_workout_plan_days d on d.plan_id = p.id
  where d.id = p_day_id and p.user_id = p_user_id
    and d.archived_at is null and p.archived_at is null
  for update of p;
  if not found then
    raise exception 'Workout day not found.' using errcode = 'P0002';
  end if;
  if v_plan.program_start_date is not null then
    raise exception 'Use the phased program editor to preserve phase scheduling.' using errcode='23514';
  end if;

  select * into v_day
  from public.user_workout_plan_days
  where id = p_day_id and plan_id = v_plan.id and archived_at is null
  for update;
  if p_expected_updated_at is not null and v_day.updated_at is distinct from p_expected_updated_at then
    raise exception 'Workout day changed after it was opened.' using errcode = '40001';
  end if;
  if nullif(btrim(coalesce(p_day->>'day_name', '')), '') is null then
    raise exception 'Workout day name is required.' using errcode = '23514';
  end if;
  if nullif(p_day->>'weekday', '') is not null
     and p_day->>'weekday' not in ('Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday') then
    raise exception 'Workout day weekday is invalid.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_day->'exercises') <> 'array' or jsonb_array_length(p_day->'exercises') = 0 then
    raise exception 'Add at least one exercise before saving this workout day.' using errcode = '23514';
  end if;
  if jsonb_array_length(p_day->'exercises') > 50 then
    raise exception 'A training day can contain at most 50 exercises.' using errcode = '22023';
  end if;

  select count(*) into v_duplicate_count
  from (
    select coalesce(value->>'id', value->>'plan_exercise_id') as stable_id
    from jsonb_array_elements(p_day->'exercises')
    where nullif(coalesce(value->>'id', value->>'plan_exercise_id'), '') is not null
    group by 1 having count(*) > 1
  ) duplicates;
  if v_duplicate_count > 0 then
    raise exception 'Workout day payload contains duplicate exercise identities.' using errcode = '23505';
  end if;

  for v_exercise in
    select value, ordinality
    from jsonb_array_elements(p_day->'exercises') with ordinality as exercises(value, ordinality)
  loop
    if nullif(btrim(coalesce(v_exercise.value->>'exercise_name', '')), '') is null then
      raise exception 'Every exercise requires a name.' using errcode = '23514';
    end if;
    if coalesce(nullif(v_exercise.value->>'sets', '')::integer, 3) <= 0
       or coalesce(nullif(v_exercise.value->>'rest_seconds', '')::integer, 75) < 0 then
      raise exception 'Exercise sets and rest values are invalid.' using errcode = '23514';
    end if;
    if nullif(coalesce(v_exercise.value->>'id', v_exercise.value->>'plan_exercise_id'), '') is not null then
      v_exercise_id := coalesce(v_exercise.value->>'id', v_exercise.value->>'plan_exercise_id')::uuid;
      perform 1 from public.user_workout_plan_exercises
      where id = v_exercise_id and plan_day_id = p_day_id;
      if not found then
        raise exception 'A workout exercise does not belong to this day.' using errcode = '23514';
      end if;
    end if;
  end loop;

  for v_exercise in
    select value, ordinality
    from jsonb_array_elements(p_day->'exercises') with ordinality as exercises(value, ordinality)
  loop
    v_exercise_id := null;
    if nullif(coalesce(v_exercise.value->>'id', v_exercise.value->>'plan_exercise_id'), '') is not null then
      v_exercise_id := coalesce(v_exercise.value->>'id', v_exercise.value->>'plan_exercise_id')::uuid;
      update public.user_workout_plan_exercises
      set workout_id = null,
          source_workout_id = nullif(v_exercise.value->>'source_workout_id', ''),
          exercise_name = btrim(v_exercise.value->>'exercise_name'),
          category = nullif(v_exercise.value->>'category', ''),
          target_muscle = nullif(v_exercise.value->>'target_muscle', ''),
          equipment = nullif(v_exercise.value->>'equipment', ''),
          sets = coalesce(nullif(v_exercise.value->>'sets', '')::integer, 3),
          reps = coalesce(nullif(v_exercise.value->>'reps', ''), '8-12'),
          rest_seconds = coalesce(nullif(v_exercise.value->>'rest_seconds', '')::integer, 75),
          instructions = nullif(v_exercise.value->>'instructions', ''),
          exercise_url = nullif(v_exercise.value->>'exercise_url', ''),
          video_url = nullif(v_exercise.value->>'video_url', ''),
          custom_video_url = nullif(v_exercise.value->>'custom_video_url', ''),
          sort_order = v_exercise.ordinality,
          order_index = v_exercise.ordinality,
          block_type = nullif(v_exercise.value->>'block_type', ''),
          weight = nullif(v_exercise.value->>'weight', ''),
          tempo = nullif(v_exercise.value->>'tempo', ''),
          notes = nullif(btrim(coalesce(v_exercise.value->>'notes', '')), ''),
          archived_at = null
      where id = v_exercise_id and plan_day_id = p_day_id;
    else
      insert into public.user_workout_plan_exercises (
        plan_day_id, workout_id, source_workout_id, exercise_name, category,
        target_muscle, equipment, sets, reps, rest_seconds, instructions,
        exercise_url, video_url, custom_video_url, sort_order, order_index,
        block_type, weight, tempo, notes
      ) values (
        p_day_id, null, nullif(v_exercise.value->>'source_workout_id', ''),
        btrim(v_exercise.value->>'exercise_name'), nullif(v_exercise.value->>'category', ''),
        nullif(v_exercise.value->>'target_muscle', ''), nullif(v_exercise.value->>'equipment', ''),
        coalesce(nullif(v_exercise.value->>'sets', '')::integer, 3),
        coalesce(nullif(v_exercise.value->>'reps', ''), '8-12'),
        coalesce(nullif(v_exercise.value->>'rest_seconds', '')::integer, 75),
        nullif(v_exercise.value->>'instructions', ''), nullif(v_exercise.value->>'exercise_url', ''),
        nullif(v_exercise.value->>'video_url', ''), nullif(v_exercise.value->>'custom_video_url', ''),
        v_exercise.ordinality, v_exercise.ordinality,
        nullif(v_exercise.value->>'block_type', ''), nullif(v_exercise.value->>'weight', ''),
        nullif(v_exercise.value->>'tempo', ''), nullif(btrim(coalesce(v_exercise.value->>'notes', '')), '')
      ) returning id into v_exercise_id;
    end if;
    v_keep_ids := array_append(v_keep_ids, v_exercise_id);
  end loop;

  update public.user_workout_plan_exercises
  set archived_at = v_now
  where plan_day_id = p_day_id
    and archived_at is null
    and not (id = any(v_keep_ids));

  update public.user_workout_plan_days
  set day_name = btrim(p_day->>'day_name'),
      focus = case when p_day ? 'focus' then nullif(btrim(coalesce(p_day->>'focus', '')), '') else focus end,
      weekday = nullif(p_day->>'weekday', ''),
      notes = nullif(btrim(coalesce(p_day->>'notes', '')), ''),
      session_duration_minutes = nullif(p_day->>'session_duration_minutes', '')::integer,
      updated_at = v_now
  where id = p_day_id
  returning * into v_day;

  -- Active-plan edits rebuild through the same canonical activation routine.
  -- Full-plan save passes false here and performs one rebuild after all days.
  if v_plan.is_active and p_rebuild_schedule then
    perform public.activate_workout_plan_atomic(
      p_user_id,
      v_plan.id,
      p_schedule_start_date,
      null
    );
  end if;

  select coalesce(jsonb_agg(to_jsonb(e) order by e.sort_order), '[]'::jsonb)
  into v_exercises
  from public.user_workout_plan_exercises e
  where e.plan_day_id = p_day_id and e.archived_at is null;

  return to_jsonb(v_day) || jsonb_build_object('exercises', v_exercises);
end;
$$;

create or replace function public.save_workout_plan_atomic(
  p_user_id uuid,
  p_plan_id uuid,
  p_plan jsonb,
  p_schedule_start_date date,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.user_workout_plans%rowtype;
  v_day record;
  v_day_id uuid;
  v_keep_day_ids uuid[] := '{}'::uuid[];
  v_now timestamptz := clock_timestamp();
  v_name text := nullif(btrim(coalesce(p_plan->>'name', '')), '');
  v_source text;
  v_duplicate_count integer;
  v_total_exercises integer := 0;
begin
  perform public.assert_workout_actor(p_user_id);
  if p_schedule_start_date is null then
    raise exception 'An explicit local schedule start date is required.' using errcode = '23514';
  end if;

  select * into v_plan
  from public.user_workout_plans
  where id = p_plan_id and user_id = p_user_id and archived_at is null
  for update;
  if not found then
    raise exception 'Workout plan not found.' using errcode = 'P0002';
  end if;
  if v_plan.program_start_date is not null then
    raise exception 'Use the phased program editor to preserve phase scheduling.' using errcode='23514';
  end if;
  if p_expected_updated_at is not null and v_plan.updated_at is distinct from p_expected_updated_at then
    raise exception 'Workout plan changed after it was opened.' using errcode = '40001';
  end if;
  if v_name is null then
    raise exception 'Plan name is required.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_plan->'days') <> 'array' or jsonb_array_length(p_plan->'days') = 0 then
    raise exception 'Add at least one training day.' using errcode = '23514';
  end if;
  if jsonb_array_length(p_plan->'days') > 7 then
    raise exception 'A workout plan can contain at most seven training days.' using errcode = '22023';
  end if;
  if nullif(p_plan->>'program_duration_weeks', '')::integer is not null
     and nullif(p_plan->>'program_duration_weeks', '')::integer not between 1 and 104 then
    raise exception 'Workout plan duration must be between 1 and 104 weeks.' using errcode = '22023';
  end if;

  select count(*) into v_duplicate_count
  from (
    select value->>'weekday'
    from jsonb_array_elements(p_plan->'days')
    where nullif(value->>'weekday', '') is not null
    group by 1 having count(*) > 1
  ) duplicate_weekdays;
  if v_duplicate_count > 0 then
    raise exception 'Each scheduled weekday can appear only once in a workout plan.' using errcode = '23505';
  end if;

  for v_day in select value from jsonb_array_elements(p_plan->'days')
  loop
    if jsonb_typeof(v_day.value->'exercises') <> 'array'
       or jsonb_array_length(v_day.value->'exercises') = 0 then
      raise exception 'Every training day requires at least one exercise.' using errcode = '23514';
    end if;
    if jsonb_array_length(v_day.value->'exercises') > 50 then
      raise exception 'A training day can contain at most 50 exercises.' using errcode = '22023';
    end if;
    v_total_exercises := v_total_exercises + jsonb_array_length(v_day.value->'exercises');
  end loop;
  if v_total_exercises > 200 then
    raise exception 'A workout plan can contain at most 200 exercises.' using errcode = '22023';
  end if;

  select count(*) into v_duplicate_count
  from (
    select value->>'id' as stable_id
    from jsonb_array_elements(p_plan->'days')
    where nullif(value->>'id', '') is not null
    group by 1 having count(*) > 1
  ) duplicates;
  if v_duplicate_count > 0 then
    raise exception 'Workout plan payload contains duplicate day identities.' using errcode = '23505';
  end if;

  v_source := coalesce(nullif(p_plan->>'source', ''), v_plan.source);
  if v_source not in ('manual', 'chatgpt', 'imported') then
    raise exception 'Workout plan source is invalid.' using errcode = '23514';
  end if;

  -- Validate every supplied stable day id before changing any numbering.
  for v_day in
    select value, ordinality
    from jsonb_array_elements(p_plan->'days') with ordinality as days(value, ordinality)
  loop
    if nullif(v_day.value->>'id', '') is not null then
      v_day_id := (v_day.value->>'id')::uuid;
      perform 1 from public.user_workout_plan_days
      where id = v_day_id and plan_id = p_plan_id and archived_at is null;
      if not found then
        raise exception 'A workout day does not belong to this plan.' using errcode = '23514';
      end if;
    end if;
  end loop;

  -- Move persisted day numbers out of the visible ordinal range so reordering
  -- remains valid under unique(plan_id, day_number).
  with ranked as (
    select id, row_number() over (order by archived_at nulls first, day_number, id) as position
    from public.user_workout_plan_days
    where plan_id = p_plan_id
  )
  update public.user_workout_plan_days d
  set day_number = 1000000 + ranked.position
  from ranked
  where d.id = ranked.id;

  for v_day in
    select value, ordinality
    from jsonb_array_elements(p_plan->'days') with ordinality as days(value, ordinality)
  loop
    v_day_id := null;
    if nullif(v_day.value->>'id', '') is not null then
      v_day_id := (v_day.value->>'id')::uuid;
    else
      insert into public.user_workout_plan_days (
        plan_id, day_number, day_name, focus, weekday, notes, session_duration_minutes
      ) values (
        p_plan_id, v_day.ordinality,
        coalesce(nullif(btrim(v_day.value->>'day_name'), ''), 'Workout day ' || v_day.ordinality),
        nullif(v_day.value->>'focus', ''), nullif(v_day.value->>'weekday', ''),
        nullif(btrim(coalesce(v_day.value->>'notes', '')), ''),
        nullif(v_day.value->>'session_duration_minutes', '')::integer
      ) returning id into v_day_id;
    end if;

    perform public.save_workout_plan_day_atomic(
      p_user_id,
      v_day_id,
      v_day.value,
      p_schedule_start_date,
      null,
      false
    );
    update public.user_workout_plan_days
    set day_number = v_day.ordinality, archived_at = null
    where id = v_day_id;
    v_keep_day_ids := array_append(v_keep_day_ids, v_day_id);
  end loop;

  update public.user_workout_plan_exercises e
  set archived_at = v_now
  from public.user_workout_plan_days d
  where e.plan_day_id = d.id and d.plan_id = p_plan_id
    and d.archived_at is null and not (d.id = any(v_keep_day_ids))
    and e.archived_at is null;

  update public.user_workout_plan_days
  set archived_at = v_now
  where plan_id = p_plan_id
    and archived_at is null
    and not (id = any(v_keep_day_ids));

  update public.user_workout_plans
  set name = v_name,
      source = v_source,
      goal = nullif(btrim(coalesce(p_plan->>'goal', '')), ''),
      description = nullif(btrim(coalesce(p_plan->>'description', '')), ''),
      chatgpt_source = coalesce(
        nullif(p_plan->>'chatgpt_source', '')::boolean,
        v_source in ('chatgpt', 'imported')
      ),
      program_duration_weeks = nullif(p_plan->>'program_duration_weeks', '')::integer,
      days_per_week = jsonb_array_length(p_plan->'days'),
      session_duration_minutes = nullif(p_plan->>'session_duration_minutes', '')::integer,
      updated_at = v_now
  where id = p_plan_id and user_id = p_user_id
  returning * into v_plan;

  if v_plan.is_active then
    perform public.activate_workout_plan_atomic(
      p_user_id,
      p_plan_id,
      p_schedule_start_date,
      null
    );
    select * into v_plan
    from public.user_workout_plans
    where id = p_plan_id and user_id = p_user_id;
  end if;

  return to_jsonb(v_plan);
end;
$$;

create or replace function public.start_or_resume_workout_session_atomic(
  p_user_id uuid,p_plan_day_id uuid,p_scheduled_session_id uuid default null
)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_result jsonb; v_session public.workout_sessions%rowtype;
begin
  perform public.assert_workout_actor(p_user_id);
  perform 1 from public.user_workout_plans p join public.user_workout_plan_days d on d.plan_id=p.id
    where d.id=p_plan_day_id and p.user_id=p_user_id and d.program_phase_id is not null for update of p;
  if found then
    if not exists(select 1 from public.user_workout_plan_days d
      join public.user_workout_program_phases phase on phase.id=d.program_phase_id
      join public.user_workout_sessions s on s.plan_day_id=d.id and s.program_phase_id=phase.id
      join public.user_workout_plans p on p.id=d.plan_id
      where d.id=p_plan_day_id and phase.state='approved' and s.id=p_scheduled_session_id and s.user_id=p_user_id and (p.is_active or s.status='started') and s.status in ('scheduled','started')) then
      raise exception 'An approved scheduled phase occurrence is required to start this workout.' using errcode='23514';
    end if;
  end if;
  v_result:=private.aw2c_core_start_or_resume_workout_session_atomic(p_user_id,p_plan_day_id,p_scheduled_session_id);
  select * into strict v_session from public.workout_sessions session
  where session.id=(v_result->'session'->>'id')::uuid and session.user_id=p_user_id;
  if not exists(select 1 from public.workout_session_timeline_events event where event.workout_session_id=v_session.id and event.event_type='session_started') then
    perform private.append_workout_session_timeline_event(
      v_session.id,v_session.user_id,'session_started',v_session.started_at,'runtime',
      'runtime:session_started:'||v_session.id::text,
      jsonb_build_object('sessionSource',v_session.source,'planId',v_session.plan_id,'planDayId',v_session.plan_day_id,'scheduledSessionId',v_session.scheduled_session_id)
    );
  end if;
  return v_result;
end $function$;

-- Legacy client table writes must not bypass the phase edit/history guard.
create function private.require_phased_template_rpc() returns trigger
language plpgsql set search_path='' as $$
declare v_plan_id uuid;v_phase boolean;
begin
  if current_user not in ('authenticated','anon','service_role') then
    if tg_op='DELETE' then return old;else return new;end if;
  end if;
  if tg_table_name='user_workout_plan_days' then
    if tg_op<>'INSERT' then
      select exists(select 1 from public.user_workout_plans p where p.id=old.plan_id and p.program_start_date is not null) into v_phase;
      if v_phase then raise exception 'Use the training phase edit operation.' using errcode='42501';end if;
    end if;
    if tg_op<>'DELETE' then
      select exists(select 1 from public.user_workout_plans p where p.id=new.plan_id and p.program_start_date is not null) into v_phase;
      if v_phase or new.program_phase_id is not null then raise exception 'Use the training phase edit operation.' using errcode='42501';end if;
    end if;
  else
    if tg_op<>'INSERT' then
      select exists(select 1 from public.user_workout_plan_days d where d.id=old.plan_day_id and d.program_phase_id is not null) into v_phase;
      if v_phase then raise exception 'Use the training phase edit operation.' using errcode='42501';end if;
    end if;
    if tg_op<>'DELETE' then
      select exists(select 1 from public.user_workout_plan_days d where d.id=new.plan_day_id and d.program_phase_id is not null) into v_phase;
      if v_phase then raise exception 'Use the training phase edit operation.' using errcode='42501';end if;
    end if;
  end if;
  if tg_op='DELETE' then return old;else return new;end if;
end; $$;
revoke all on function private.require_phased_template_rpc() from public,anon,authenticated,service_role;
create function private.require_phased_plan_marker_rpc() returns trigger
language plpgsql set search_path='' as $$
begin
  if current_user in ('authenticated','anon','service_role') then
    if tg_op='INSERT' and new.program_start_date is not null then raise exception 'Use the training program creation operation.' using errcode='42501';end if;
    if tg_op='UPDATE' and (new.program_start_date is distinct from old.program_start_date or (old.program_start_date is not null and (new.is_active is distinct from old.is_active or new.is_default is distinct from old.is_default or new.archived_at is distinct from old.archived_at or new.program_duration_weeks is distinct from old.program_duration_weeks))) then raise exception 'Use the training program scheduling operation.' using errcode='42501';end if;
  end if;
  return new;
end; $$;
revoke all on function private.require_phased_plan_marker_rpc() from public,anon,authenticated,service_role;
create trigger require_phased_plan_marker before insert or update on public.user_workout_plans for each row execute function private.require_phased_plan_marker_rpc();
create trigger require_phased_day_rpc before insert or update or delete on public.user_workout_plan_days for each row execute function private.require_phased_template_rpc();
create trigger require_phased_exercise_rpc before insert or update or delete on public.user_workout_plan_exercises for each row execute function private.require_phased_template_rpc();

-- Preserve the authoritative verified provider identity of a saved legacy-path plan exercise.
-- Do not infer identity by display name, mutate catalog records, or rewrite existing snapshots.
create or replace function private.freeze_workout_session_muscle_snapshot_v2(
  p_session_id uuid,
  p_source text default 'session_start'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.workout_sessions%rowtype;
  v_snapshot_id uuid;
  v_source_plan_updated_at timestamptz;
begin
  if p_source not in ('session_start', 'terminal_insert') then
    raise exception 'Unsupported workout-session snapshot boundary.' using errcode = '23514';
  end if;

  select * into v_session
  from public.workout_sessions session
  where session.id = p_session_id
  for update;
  if not found then raise exception 'Workout session not found.' using errcode = 'P0002'; end if;

  if exists (select 1 from public.workout_session_muscle_snapshots snapshot where snapshot.workout_session_id = v_session.id) then
    raise exception 'The V2 snapshot creator cannot replace an existing snapshot.' using errcode = '23505';
  end if;

  if v_session.plan_id is not null then
    select plan.updated_at into v_source_plan_updated_at
    from public.user_workout_plans plan
    where plan.id = v_session.plan_id and plan.user_id = v_session.user_id;
  end if;

  insert into public.workout_session_muscle_snapshots (
    user_id, workout_session_id, scheduled_session_id, plan_id, plan_day_id,
    plan_week_id, plan_session_id, snapshot_schema_version, taxonomy_version,
    mapping_schema_version, calculation_engine_version, threshold_profile_version,
    result_schema_version, workload_model_version, completeness, reason_codes,
    source, source_plan_updated_at, frozen_at
  ) values (
    v_session.user_id, v_session.id, v_session.scheduled_session_id, v_session.plan_id,
    v_session.plan_day_id, v_session.plan_week_id, v_session.plan_session_id,
    'workout_session_muscle_snapshot_v2', 'advanced_visible_v1',
    'exercise_muscle_mapping_v2', 'muscle_load_resistance_sets_v2',
    'advanced_exposure_v1', 'advanced_muscle_exposure_result_v1', 'resistance_sets_v1',
    'unavailable', array['snapshot_building']::text[], p_source,
    v_source_plan_updated_at, v_session.started_at
  ) returning id into v_snapshot_id;

  perform set_config('plaivra.session_snapshot_mutation_id', v_snapshot_id::text, true);

  with source_items as (
    select plan_exercise.*, activity.id as activity_id, activity.catalog_source,
      activity.catalog_activity_id, activity.planned_prescription as activity_prescription,
      phase.phase_slug, phase.phase_name_snapshot,
      case when plan_exercise.source_workout_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        then plan_exercise.source_workout_id::uuid else null end as source_uuid
    from public.user_workout_plan_exercises plan_exercise
    left join public.user_workout_plan_activities activity
      on activity.source_legacy_plan_exercise_id = plan_exercise.id and activity.archived_at is null
    left join public.user_workout_plan_phases phase on phase.id = activity.plan_phase_id
    where plan_exercise.plan_day_id = v_session.plan_day_id and plan_exercise.archived_at is null
  ), resolved as (
    select source_item.*, coalesce(global_exercise.id, provider_exercise.exercise_id) as global_exercise_id,
      custom_exercise.id as custom_exercise_id, provider_exercise.provider,
      provider_exercise.provider_activity_id
    from source_items source_item
    left join public.exercises global_exercise
      on global_exercise.id = source_item.source_uuid and global_exercise.is_global and global_exercise.is_approved
    left join public.user_custom_exercises custom_exercise
      on custom_exercise.id = source_item.source_uuid and custom_exercise.user_id = v_session.user_id
    left join lateral (
      select link.exercise_id, link.provider, link.provider_activity_id
      from public.exercise_provider_links link
      join public.exercises exercise on exercise.id = link.exercise_id
      where (source_item.catalog_activity_id is not null
          or (global_exercise.id is null and custom_exercise.id is null and source_item.source_uuid is not null))
        and link.provider = 'plaivra_activity_catalog'
        and link.provider_activity_id = coalesce(source_item.catalog_activity_id, source_item.source_workout_id)
        and link.verification_status = 'verified'
        and exercise.is_global and exercise.is_approved
      order by link.verified_at desc nulls last, link.id limit 1
    ) provider_exercise on true
  )
  insert into public.workout_session_muscle_snapshot_items (
    snapshot_id, user_id, source_plan_exercise_id, source_plan_activity_id,
    item_order, phase_slug, phase_name_snapshot, activity_name_snapshot,
    planned_target_type, planned_global_exercise_id, planned_custom_exercise_id,
    planned_provider, planned_provider_activity_id, planned_mapping_set_id,
    planned_custom_mapping_set_id, planned_mapping_version, planned_mapping_schema_version,
    planned_mapping_checksum, planned_custom_identity_snapshot, planned_custom_mapping_entries,
    planned_prescription, planned_sets
  )
  select v_snapshot_id, v_session.user_id, resolved.id, resolved.activity_id,
    row_number() over (order by resolved.sort_order, resolved.id)::integer,
    resolved.phase_slug, resolved.phase_name_snapshot, resolved.exercise_name,
    case when resolved.global_exercise_id is not null then 'global_exercise'
         when resolved.custom_exercise_id is not null then 'custom_exercise' end,
    resolved.global_exercise_id, resolved.custom_exercise_id,
    resolved.provider, resolved.provider_activity_id, global_mapping.id, custom_mapping.id,
    coalesce(global_mapping.mapping_version, custom_mapping.mapping_version),
    coalesce(global_mapping.schema_version, custom_mapping.schema_version),
    coalesce(global_mapping.checksum, custom_mapping.checksum),
    case when resolved.custom_exercise_id is not null then jsonb_build_object(
      'id', resolved.custom_exercise_id, 'name', custom_identity.name,
      'equipment', custom_identity.equipment, 'targetMuscle', custom_identity.target_muscle) end,
    case when custom_mapping.id is not null then private.phase3_custom_mapping_entries(custom_mapping.id) end,
    case when jsonb_typeof(resolved.activity_prescription) = 'object' then resolved.activity_prescription
      else jsonb_strip_nulls(jsonb_build_object(
        'sets', resolved.sets, 'reps', case when resolved.duration_seconds is null then resolved.reps end, 'rest_seconds', resolved.rest_seconds,
        'duration_seconds', resolved.duration_seconds, 'target_rir', resolved.target_rir, 'activity_kind', resolved.activity_kind)) end,
    resolved.sets
  from resolved
  left join public.user_custom_exercises custom_identity
    on custom_identity.id = resolved.custom_exercise_id and custom_identity.user_id = v_session.user_id
  left join lateral (
    select mapping.* from private.resolve_muscle_mapping(
      resolved.global_exercise_id, 'exercise_muscle_mapping_v2', v_session.started_at) mapping
  ) global_mapping on true
  left join lateral (
    select mapping.* from private.resolve_custom_muscle_mapping(
      v_session.user_id, resolved.custom_exercise_id, 'exercise_muscle_mapping_v2', v_session.started_at) mapping
  ) custom_mapping on true
  order by resolved.sort_order, resolved.id;

  perform private.phase3_refresh_snapshot_completeness(
    v_snapshot_id, case when p_source = 'terminal_insert' then 'terminal_insert' end);
  perform private.assert_workout_session_muscle_snapshot_supported(v_snapshot_id);
  return v_snapshot_id;
end
$$;
revoke all on function private.freeze_workout_session_muscle_snapshot_v2(uuid,text) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
