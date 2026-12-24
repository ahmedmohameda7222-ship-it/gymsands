import assert from "node:assert/strict";
const {default:EmbeddedPostgres}=await import(process.env.EMBEDDED_POSTGRES_MODULE??"embedded-postgres");
import fs from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
// Disposable native PostgreSQL only. Supabase service schemas are minimal local test substitutes.
const dir=fs.mkdtempSync(path.join(tmpdir(),"plaivra-workout-phases-replay-"));
const pg=new EmbeddedPostgres({databaseDir:dir,user:"postgres",password:"disposable-test-only",port:Number(process.env.PLAIVRA_PHASE_TEST_PORT??55436),persistent:false,autoRehydrateSymlinks:true,postgresFlags:["-c","unix_socket_directories=","-c","listen_addresses=127.0.0.1"],onLog:()=>{}});
await pg.initialise();await pg.start();
const client=pg.getPgClient();await client.connect();
try{
await client.query(`
create role anon;create role authenticated;create role service_role bypassrls;
create role supabase_auth_admin;create role authenticator;create role dashboard_user;
create schema auth;create schema storage;create schema extensions;create schema supabase_migrations;create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);
create extension pgcrypto schema extensions;
set search_path=public,extensions;
create table auth.users(id uuid primary key default gen_random_uuid(),email text, raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now(),email_confirmed_at timestamptz,last_sign_in_at timestamptz,is_sso_user boolean default false,deleted_at timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),created_at timestamptz default now(),updated_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user)$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner uuid,owner_id text,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:greatest(array_length(string_to_array(name,'/'),1)-1,0)]$$;
grant usage on schema auth,storage,extensions to anon,authenticated,service_role;
grant execute on all functions in schema auth to anon,authenticated,service_role;
`);
const migrations=fs.readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")).sort();
let count=0;let replayBlock=null;
for(const f of migrations){
 try{
   const markers={"20260721012814":"20260717051011","20260722013000":"20260721012814","20260722070000":"20260721224813","20260722113000":"20260721012814","20260722224500":"20260722161542","20260725013000":"20260724232734"};
   const marker=markers[f.split("_")[0]];if(marker)await client.query("update public.release_schema_compatibility set migration_version=$1 where singleton",[marker]);
   await client.query(fs.readFileSync(path.join("supabase/migrations",f),"utf8"));
   await client.query("insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)",[f.split("_")[0],f.slice(f.indexOf("_")+1,-4),[]]);console.log("PASS",f);count++;
 }catch(error){replayBlock={file:f,code:error.code,message:error.message};console.error("BLOCK",f,error.code,error.message,error.detail??"");break;}
}
console.log("Applied",count,"of",migrations.length);
if(count!==100||replayBlock?.file!=="20260827103000_nutrition_v1_long_term_architecture_corrections.sql"||replayBlock?.code!=="0A000"||!replayBlock.message.includes("pg_cron"))throw Error("Unexpected replay boundary; do not skip unrelated errors.");
await client.query("rollback");
for(const f of migrations.filter(f=>f.startsWith("20261224"))){
 await client.query(fs.readFileSync(path.join("supabase/migrations",f),"utf8"));
 console.log("PASS workout/MCP forward migration",f);
}
const u="11111111-1111-4111-8111-111111111111";
await client.query("insert into auth.users(id,email) values($1,'synthetic-phase-fixture@example.invalid')",[u]);
await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[u]);
const bench=(await client.query("select id,name from public.exercises where id='3eab8f04-2b5f-5c5e-9fed-41c63b90d45b'")).rows[0];
assert.ok(bench);
const plank=(await client.query("select id,name from public.exercises where lower(name) like '%plank%' and is_global and is_approved order by name limit 1")).rows[0]??bench;
const strength={exercise_name:bench.name,source_workout_id:bench.id,sets:2,reps:"10",rest_seconds:75,category:"strength",block_type:"strength",activity_kind:"strength",target_rir:4};
const timed={exercise_name:plank.name,source_workout_id:plank.id,sets:1,duration_seconds:60,rest_seconds:0,category:"warmup",block_type:"warmup",activity_kind:"mobility"};
const day=(n,weekday,name)=>({day_number:n,weekday,day_name:name,session_duration_minutes:75,exercises:[timed,strength]});
const plan={name:"Synthetic real replay program",source:"chatgpt",duration_weeks:8,idempotency_key:"native-real-replay-0001",phases:[{phase_number:1,name:"Return",duration_weeks:2,target_rir:4,min_session_duration_minutes:60,max_session_duration_minutes:75,days:[day(1,"Monday","Upper A"),day(2,"Tuesday","Lower A"),day(3,"Thursday","Full Body")]},{phase_number:2,name:"Build",duration_weeks:6,requires_recovery_approval:true,min_session_duration_minutes:75,max_session_duration_minutes:90,days:[day(1,"Monday","Upper A"),day(2,"Tuesday","Lower A"),day(3,"Wednesday","Upper B"),day(4,"Thursday","Lower B")]}]};
const created=(await client.query("select public.create_workout_program_atomic($1,$2::jsonb,true,'2026-12-28') as p",[u,JSON.stringify(plan)])).rows[0].p;
assert.equal(created.scheduled_sessions_created,6);assert.equal(created.phases[0].days[0].exercises[0].reps,null);
const scheduled=(await client.query("select id,plan_day_id from public.user_workout_sessions where user_workout_plan_id=$1 order by scheduled_date limit 1",[created.id])).rows[0];
const started=(await client.query("select public.start_or_resume_workout_session_atomic($1,$2,$3) as result",[u,scheduled.plan_day_id,scheduled.id])).rows[0].result;
const session=started.session;assert.ok(session.id);
const frozen=(await client.query("select i.source_plan_exercise_id,i.planned_prescription,i.planned_mapping_set_id,i.activity_name_snapshot from public.workout_session_muscle_snapshot_items i join public.workout_session_muscle_snapshots s on s.id=i.snapshot_id where s.workout_session_id=$1 order by i.item_order",[session.id])).rows;
assert.equal(frozen.length,2);assert.equal(frozen[0].planned_prescription.duration_seconds,60);assert.equal(frozen[0].planned_prescription.reps,undefined);assert.equal(frozen[1].planned_prescription.target_rir,4);assert.ok(frozen[1].planned_mapping_set_id);console.log("PASS actual session freeze and reviewed heatmap identity");
const writes=[{plan_exercise_id:frozen[0].source_plan_exercise_id,exercise_name:frozen[0].activity_name_snapshot,set_number:1,reps:null,weight_kg:null,performance_metrics:[{metric_key:"duration_seconds",metric_version:1,side:"none",value:52,source:"manual"}],completed_at:new Date().toISOString()},{plan_exercise_id:frozen[1].source_plan_exercise_id,exercise_name:frozen[1].activity_name_snapshot,set_number:1,reps:10,weight_kg:35,completed_at:new Date().toISOString()}];
await client.query("select public.upsert_workout_set_logs_atomic($1,$2,$3::jsonb)",[u,session.id,JSON.stringify(writes)]);
const metrics=(await client.query("select m.metric_key,m.value,l.reps,l.weight_kg from public.exercise_log_metric_values m join public.exercise_logs l on l.id=m.exercise_log_id where m.workout_session_id=$1 order by m.metric_key",[session.id])).rows;
assert.ok(metrics.some(m=>m.metric_key==="duration_seconds"&&Number(m.value)===52&&m.reps===null&&m.weight_kg===null));assert.ok(metrics.some(m=>m.metric_key==="repetitions"&&Number(m.value)===10));console.log("PASS actual timed and strength performed metric persistence");
await client.query("select public.complete_workout_session_atomic($1,$2,null,45,null)",[u,session.id]);
const history=(await client.query("select id,status,completed_at from public.workout_sessions where id=$1",[session.id])).rows[0];assert.equal(history.status,"completed");
const advanced=(await client.query("select public.transition_workout_program_phase_atomic($1,$2,$3,'approve','2027-01-11',$4::timestamptz) as p",[u,created.id,created.phases[1].id,created.updated_at])).rows[0].p;
assert.equal(advanced.scheduled_sessions_created,24);const countAll=(await client.query("select count(*)::int as c from public.user_workout_sessions where user_workout_plan_id=$1",[created.id])).rows[0].c;assert.equal(countAll,30);
assert.deepEqual((await client.query("select id,status,completed_at from public.workout_sessions where id=$1",[session.id])).rows[0],history);
console.log("PASS real completed history unchanged, actual schedule now 30");

}finally{await client.end();await pg.stop();}
