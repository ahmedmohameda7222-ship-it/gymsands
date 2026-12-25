import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const {PGlite}=await import(process.env.PGLITE_MODULE??"@electric-sql/pglite");
const {pgcrypto}=await import(process.env.PGLITE_PGCRYPTO_MODULE??"@electric-sql/pglite/contrib/pgcrypto");
const db=new PGlite({extensions:{pgcrypto}});
const read=p=>readFileSync(p,"utf8");
const migration=read("supabase/migrations/20261225161759_library_v2_session_mapping_bridge.sql");
const payload=migration.split("$manifest$")[1].trim().split("\n").map(JSON.parse);
const foundation=read("supabase/migrations/20260718214000_muscle_intelligence_phase4a_advanced_atlas_foundation.sql");
const correction=read("supabase/migrations/20260719000336_muscle_intelligence_phase4a_required_corrections.sql");
const original=read("supabase/migrations/20260716215602_muscle_intelligence_phase1_foundation.sql");
function fn(source,qualified){const start=source.indexOf("create or replace function "+qualified+"(");assert(start>=0,qualified);return source.slice(start,source.indexOf("$function$;",source.indexOf("as $function$",start))+11);}
await db.exec(`
create schema private; create schema extensions; create extension pgcrypto schema extensions;
create role anon; create role authenticated; create role service_role;
create table public.exercises(id uuid primary key,source text not null,source_id text,name text not null,slug text unique,equipment text[] not null default '{}',is_approved bool default false,is_global bool default true,unique(source,source_id));
create table public.exercise_provider_links(id uuid primary key default gen_random_uuid(),exercise_id uuid references public.exercises(id),provider text not null,provider_activity_id text not null,provider_slug text,provider_version text,verification_status text not null,verified_at timestamptz,unique(provider,provider_activity_id));
create table public.exercise_muscle_mapping_sets(id uuid primary key,exercise_id uuid not null references public.exercises(id),mapping_version int not null check(mapping_version>0),status text not null check(status in ('draft','published','retired')),source text not null,schema_version text not null,checksum text not null check(checksum~'^[0-9a-f]{64}$'),published_at timestamptz,retired_at timestamptz,updated_at timestamptz default now(),unique(exercise_id,mapping_version));
create unique index published_current on public.exercise_muscle_mapping_sets(exercise_id,schema_version) where status='published';
create table public.exercise_muscle_mapping_entries(id uuid primary key default gen_random_uuid(),mapping_set_id uuid not null references public.exercise_muscle_mapping_sets(id),muscle_id text not null,role text not null,contribution numeric not null,side_scope text not null check(side_scope in ('bilateral','left','right')),sort_order int not null check(sort_order>0),unique(mapping_set_id,muscle_id),unique(mapping_set_id,sort_order),check((role='primary' and contribution in(1,.75)) or (role='secondary' and contribution in(.5,.25)) or(role='stabilizer' and contribution=0)));
create function private.is_admin() returns boolean language sql as $$select false$$;
create table public.workout_session_muscle_snapshots(id uuid primary key,completeness text,reason_codes text[]);
create table public.workout_session_muscle_snapshot_items(snapshot_id uuid,planned_prescription jsonb,actual_target_type text,actual_mapping_set_id uuid,actual_custom_mapping_set_id uuid,actual_provider_activity_id text,actual_global_exercise_id uuid,actual_custom_exercise_id uuid,planned_mapping_set_id uuid,planned_custom_mapping_set_id uuid,planned_provider_activity_id text,planned_global_exercise_id uuid,planned_custom_exercise_id uuid);
`);
for(const [source,name] of [[original,"private.muscle_taxonomy_display_order"],[foundation,"private.advanced_muscle_taxonomy_display_order"],[foundation,"private.muscle_mapping_display_order"],[foundation,"private.exercise_muscle_mapping_checksum"],[foundation,"private.enforce_global_mapping_entry_schema"],[correction,"private.enforce_global_mapping_set_lifecycle"],[correction,"public.publish_exercise_muscle_mapping_set"]])await db.exec(fn(source,name));
await db.exec("create trigger global_entry_schema before insert or update on public.exercise_muscle_mapping_entries for each row execute function private.enforce_global_mapping_entry_schema(); create trigger global_mapping_lifecycle before update or delete on public.exercise_muscle_mapping_sets for each row execute function private.enforce_global_mapping_set_lifecycle();");
const previous=[];
for(const a of payload.slice(0,9)){
 const e=randomUUID(),m=randomUUID();
 await db.query("insert into public.exercises values($1,'plaivra_curated',$2,$3,$4,'{}',true,true)",[e,a.id,a.name,'old-'+a.slug]);
 await db.query("insert into public.exercise_provider_links(exercise_id,provider,provider_activity_id,verification_status,verified_at) values($1,'plaivra_activity_catalog',$2,'verified',now())",[e,a.id]);
 await db.query("insert into public.exercise_muscle_mapping_sets(id,exercise_id,mapping_version,status,source,schema_version,checksum) values($1,$2,2,'draft','old-curated','exercise_muscle_mapping_v2',repeat('0',64))",[m,e]);
 await db.query("insert into public.exercise_muscle_mapping_entries(mapping_set_id,muscle_id,role,contribution,side_scope,sort_order) values($1,'pectoralis.upper','primary',1,'bilateral',1)",[m]);
 await db.query("update public.exercise_muscle_mapping_sets set checksum=private.exercise_muscle_mapping_checksum(id) where id=$1",[m]);
 await db.exec("select set_config('request.jwt.claim.role','service_role',false)");
 await db.query("select public.publish_exercise_muscle_mapping_set($1)",[m]);
 const old=(await db.query("select checksum from public.exercise_muscle_mapping_sets where id=$1",[m])).rows[0];previous.push({m,e,checksum:old.checksum});
}
const oldSnapshot=randomUUID();
await db.query("insert into public.workout_session_muscle_snapshots values($1,'partial',array['mapping_unavailable'])",[oldSnapshot]);
await db.query("insert into public.workout_session_muscle_snapshot_items(snapshot_id,planned_prescription,planned_mapping_set_id,planned_global_exercise_id) values($1,'{\"activity_kind\":\"strength\"}',$2,$3)",[oldSnapshot,previous[0].m,previous[0].e]);
const count=async(q)=>Number((await db.query(q)).rows[0].count);
assert.equal(await count("select count(*) from public.exercise_provider_links"),9);
await db.exec(migration);
assert.equal(await count("select count(*) from public.exercise_provider_links"),584);
assert.equal(await count("select count(*) from public.exercise_muscle_mapping_sets where status='published'"),584);
assert.equal(await count("select count(*) from public.exercise_muscle_mapping_sets where status='retired'"),9);
assert.equal(await count("select count(*) from public.exercise_muscle_mapping_sets where checksum<>private.exercise_muscle_mapping_checksum(id)"),0);
for(const old of previous)assert.deepEqual((await db.query("select status,checksum from public.exercise_muscle_mapping_sets where id=$1",[old.m])).rows[0],{status:"retired",checksum:old.checksum});
for(const a of payload){
 const actual=(await db.query("select e.muscle_id,e.role,e.contribution,e.side_scope from public.exercise_muscle_mapping_entries e where e.mapping_set_id=$1 order by e.sort_order",[a.profile_id])).rows.map(x=>[x.muscle_id,x.role,Number(x.contribution),x.side_scope]);
 assert.deepEqual(actual,a.entries,a.name);
}
assert.equal((await db.query("select completeness from public.workout_session_muscle_snapshots where id=$1",[oldSnapshot])).rows[0].completeness,"partial");
assert.equal((await db.query("select planned_mapping_set_id from public.workout_session_muscle_snapshot_items where snapshot_id=$1",[oldSnapshot])).rows[0].planned_mapping_set_id,previous[0].m);
await db.exec(migration);
assert.equal(await count("select count(*) from public.exercise_muscle_mapping_sets"),593);
for(const [p,expected] of [[{activity_kind:"mobility",duration_seconds:60},true],[{activity_kind:"strength",reps:"20–30 sec each side"},true],[{activity_kind:"strength",reps:"6 each side"},false],[{activity_kind:"strength",reps:"30–20 sec each side"},false],[{},false]]){
 assert.equal((await db.query("select private.is_explicit_non_resistance_prescription($1::jsonb) as excluded",[JSON.stringify(p)])).rows[0].excluded,expected);
}
const newSnapshot=randomUUID();
await db.query("insert into public.workout_session_muscle_snapshots values($1,'unavailable',array['snapshot_building'])",[newSnapshot]);
await db.query("insert into public.workout_session_muscle_snapshot_items(snapshot_id,planned_prescription,planned_mapping_set_id,planned_global_exercise_id) values($1,'{\"activity_kind\":\"strength\",\"reps\":\"10\"}',$2,$3),($1,'{\"activity_kind\":\"mobility\",\"duration_seconds\":60}',null,null)",[newSnapshot,payload[0].profile_id,previous[0].e]);
await db.query("select private.phase3_refresh_snapshot_completeness($1)",[newSnapshot]);
assert.equal((await db.query("select completeness from public.workout_session_muscle_snapshots where id=$1",[newSnapshot])).rows[0].completeness,"complete");
console.log("PASS: 584 exact mappings, 9 historical versions preserved, snapshot unchanged, idempotent rerun, timed exclusion and completeness.");
await db.close();
