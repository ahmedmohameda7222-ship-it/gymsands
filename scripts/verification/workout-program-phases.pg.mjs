// Install PGlite in a disposable prefix and pass its module path via PGLITE_MODULE.
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
import fs from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
const base=`
create role anon; create role authenticated; create role service_role;
create schema auth;create schema private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=clock_timestamp();return new;end$$;
create function public.assert_workout_actor(p_user_id uuid) returns void language plpgsql set search_path='' as $$begin if auth.uid() is null or auth.uid()<>p_user_id then raise exception 'Wrong actor' using errcode='42501';end if;end$$;
create table public.profiles(id uuid primary key);
create table public.user_workout_plans(id uuid primary key default gen_random_uuid(),user_id uuid references public.profiles,id_dummy text,name text not null,is_active boolean default false,is_default boolean default false,source text,goal text,description text,chatgpt_source boolean,program_duration_weeks integer,days_per_week integer,session_duration_minutes integer,archived_at timestamptz,archived_reason text,created_at timestamptz default now(),updated_at timestamptz default now());
create trigger plan_updated before update on public.user_workout_plans for each row execute function public.set_updated_at();
create table public.user_workout_plan_days(id uuid primary key default gen_random_uuid(),plan_id uuid references public.user_workout_plans on delete cascade,day_number integer check(day_number>0),day_name text,weekday text,focus text,notes text,session_duration_minutes integer,archived_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),unique(plan_id,day_number));
create table public.user_workout_plan_exercises(id uuid primary key default gen_random_uuid(),plan_day_id uuid references public.user_workout_plan_days on delete cascade,workout_id uuid,source_workout_id text,exercise_name text,category text,target_muscle text,equipment text,sets integer,reps text,rest_seconds integer,instructions text,exercise_url text,video_url text,custom_video_url text,sort_order integer,order_index integer,block_type text,weight text,tempo text,notes text,archived_at timestamptz,created_at timestamptz default now());
create table public.user_workout_sessions(id uuid primary key default gen_random_uuid(),user_id uuid references public.profiles,user_workout_plan_id uuid references public.user_workout_plans on delete cascade,plan_day_id uuid references public.user_workout_plan_days on delete set null,week_index integer,day_index integer,session_number integer,scheduled_date date,day_title text,status text default 'scheduled',started_at timestamptz,completed_at timestamptz,skipped_at timestamptz,duration_minutes integer,notes text,unique(user_workout_plan_id,week_index,day_index));
create table public.workout_sessions(id uuid primary key default gen_random_uuid(),scheduled_session_id uuid,plan_day_id uuid);
create table public.user_exercise_logs(id uuid primary key default gen_random_uuid(),user_workout_session_id uuid,plan_exercise_id uuid);
grant usage on schema public,auth,private to authenticated,service_role;
grant select on public.user_workout_plans,public.user_workout_plan_days,public.user_workout_plan_exercises,public.user_workout_sessions to authenticated;
grant update on public.user_workout_plan_days to authenticated;
`;
await db.exec(base);
await db.exec(fs.readFileSync(process.argv[2],"utf8"));
const u="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
await db.query("insert into public.profiles values ($1),($2)",[u,other]);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
const activity={exercise_name:"Synthetic catalog exercise",source_workout_id:"33333333-3333-4333-8333-333333333333",sets:2,reps:"10",rest_seconds:75,block_type:"strength",activity_kind:"strength"};
const day=(n,weekday,name)=>({day_number:n,weekday,day_name:name,exercises:[activity]});
const plan={name:"Eight-week fixture",source:"chatgpt",duration_weeks:8,phases:[
 {phase_number:1,name:"Return",duration_weeks:2,min_session_duration_minutes:60,max_session_duration_minutes:75,target_rir:4,days:[day(1,"Monday","Upper A"),day(2,"Tuesday","Lower A"),day(3,"Thursday","Full Body")]},
 {phase_number:2,name:"Build",duration_weeks:6,requires_recovery_approval:true,min_session_duration_minutes:75,max_session_duration_minutes:90,days:[day(1,"Monday","Upper A"),day(2,"Tuesday","Lower A"),day(3,"Wednesday","Upper B"),day(4,"Thursday","Lower B")]}
]};
const create=async(p,a=false)=> (await db.query("select public.create_workout_program_atomic($1,$2::jsonb,$3,$4::date) as plan",[u,JSON.stringify(p),a,"2026-12-28"])).rows[0].plan;
const rows=async id=>(await db.query("select id,week_index,phase_week_index,day_index,session_number,scheduled_date::text,day_title,status from public.user_workout_sessions where user_workout_plan_id=$1 order by scheduled_date,day_index",[id])).rows;
let pass=0;
function ok(label){pass++;console.log("PASS",label)}
const timedPlan=structuredClone(plan);
timedPlan.phases[0].days[0].exercises.push({...activity,exercise_name:"Synthetic mobility",sets:1,duration_seconds:60,block_type:"warmup",activity_kind:"mobility",target_rir:null});
const timed=await create(timedPlan,false);const timedActivity=timed.phases[0].days[0].exercises[1];
assert.equal(timedActivity.duration_seconds,60);assert.equal(timedActivity.reps,null);assert.equal(timedActivity.target_rir,null);assert.equal(timedActivity.activity_kind,"mobility");ok("timed mobility prescription does not fabricate repetitions or intensity");
const initial=await create(plan,false);assert.equal(initial.phases.length,2);assert.equal(initial.phases[0].days.length,3);assert.equal(initial.phases[1].days.length,4);assert.equal(initial.phases[0].days[0].exercises[0].target_rir,4);assert.equal((await rows(initial.id)).length,0);ok("inactive atomic graph");
await assert.rejects(db.query("select public.start_or_resume_workout_session_atomic($1,$2,null)",[u,initial.phases[1].days[0].id]),/approved scheduled phase occurrence/);ok("pending phase cannot start via day-only RPC");
const once={...plan,idempotency_key:"synthetic-request-0001"};const first=await create(once,false);const replay=await create(once,false);assert.equal(first.id,replay.id);await assert.rejects(create({...once,name:"different"},false),/different content/);ok("atomic creation idempotency and mismatch rejection");
let activated=(await db.query("select public.activate_workout_plan_atomic($1,$2,$3::date,$4::timestamptz) as plan",[u,initial.id,"2026-12-28",initial.updated_at])).rows[0].plan;assert.equal((await rows(initial.id)).length,6);ok("existing activation dispatcher schedules approved phase only");
const before=(await rows(initial.id))[0];await db.query("update public.user_workout_sessions set status='completed',completed_at=now() where id=$1",[before.id]);const completed=(await rows(initial.id))[0];
let postponed=(await db.query("select public.transition_workout_program_phase_atomic($1,$2,$3,'postpone',$4::date,$5::timestamptz) as plan",[u,initial.id,initial.phases[1].id,"2027-01-18",activated.updated_at])).rows[0].plan;assert.equal((await rows(initial.id)).length,6);assert.deepEqual((await rows(initial.id))[0],completed);ok("postponement preserves completed history");
let approved=(await db.query("select public.transition_workout_program_phase_atomic($1,$2,$3,'approve',$4::date,$5::timestamptz) as plan",[u,initial.id,initial.phases[1].id,"2027-01-18",postponed.updated_at])).rows[0].plan;const full=await rows(initial.id);assert.equal(full.length,30);assert.equal(full[6].scheduled_date,"2027-01-18");assert.equal(full[8].day_title,"Upper B");assert.deepEqual(full[0],completed);ok("approved phase adds exactly 24; total 30");
await assert.rejects(db.query("select public.transition_workout_program_phase_atomic($1,$2,$3,'approve',$4::date,$5::timestamptz)",[u,initial.id,initial.phases[1].id,"2027-01-18",postponed.updated_at]));assert.equal((await rows(initial.id)).length,30);ok("stale transition rejected without duplicate");
const invalid=structuredClone(plan);invalid.phases[1].days[1].weekday="Monday";const countBefore=(await db.query("select count(*)::int as c from public.user_workout_plans")).rows[0].c;await assert.rejects(create(invalid,true));assert.equal((await db.query("select count(*)::int as c from public.user_workout_plans")).rows[0].c,countBefore);ok("invalid phase atomic rollback");
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);await assert.rejects(db.query("select public.activate_workout_plan_atomic($1,$2,$3::date,null)",[u,initial.id,"2026-12-28"]));ok("foreign actor rejected");
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await assert.rejects(db.query("select public.save_workout_plan_atomic($1,$2,$3::jsonb,$4::date,$5::timestamptz)",[u,initial.id,JSON.stringify({name:"flatten",days:[]}),"2026-12-28",approved.updated_at]));ok("legacy editor cannot flatten phased plan");
const edited=structuredClone(plan.phases[1]);edited.days[2].day_name="Updated Upper B";const result=(await db.query("select public.save_workout_program_phase_atomic($1,$2,$3,$4::jsonb,$5::timestamptz) as plan",[u,initial.id,initial.phases[1].id,JSON.stringify(edited),approved.updated_at])).rows[0].plan;assert.equal((await rows(initial.id)).length,30);assert.equal((await rows(initial.id))[8].day_title,"Updated Upper B");assert.deepEqual((await rows(initial.id))[0],completed);ok("upcoming phase edit changes actual schedule but not completed history");
await assert.rejects(db.query("select public.save_workout_program_phase_atomic($1,$2,$3,$4::jsonb,$5::timestamptz)",[u,initial.id,initial.phases[0].id,JSON.stringify(plan.phases[0]),result.updated_at]));ok("completed phase structural edit denied");
await db.exec("set role authenticated");await assert.rejects(db.query("update public.user_workout_plan_days set day_name='bypass' where id=$1",[initial.phases[0].days[0].id]),/training phase edit operation/);await db.exec("reset role");ok("direct phased day mutation cannot bypass RPC");
const changed=structuredClone(edited);changed.duration_weeks=7;
const extended=(await db.query("select public.save_workout_program_phase_atomic($1,$2,$3,$4::jsonb,$5::timestamptz) as plan",[u,initial.id,initial.phases[1].id,JSON.stringify(changed),result.updated_at])).rows[0].plan;
assert.equal(extended.program_duration_weeks,9);assert.equal((await rows(initial.id)).length,34);assert.deepEqual((await rows(initial.id))[0],completed);ok("unstarted phase duration edit reschedules without history loss");
const copy=(await db.query("select public.duplicate_workout_plan_atomic($1,$2) as plan",[u,initial.id])).rows[0].plan;
assert.notEqual(copy.id,initial.id);assert.equal(copy.phases[1].state,"awaiting_recovery");assert.equal(copy.phases[1].duration_weeks,7);assert.equal((await rows(copy.id)).length,0);ok("duplicate preserves phase templates and resets recovery without history");
const weekly=(await db.query("insert into public.user_workout_plans(user_id,name,is_active,is_default,program_duration_weeks) values($1,'Legacy',false,false,2) returning id",[u])).rows[0].id;
await db.query("insert into public.user_workout_plan_days(plan_id,day_number,day_name,weekday) values($1,1,'Legacy Monday','Monday')",[weekly]);
await db.query("select public.activate_workout_plan_atomic($1,$2,$3::date,null)",[u,weekly,"2027-03-01"]);assert.equal((await rows(weekly)).length,2);ok("fixed weekly activation backward compatible");
console.log(pass+" SQL integration checks passed");
await db.close();
