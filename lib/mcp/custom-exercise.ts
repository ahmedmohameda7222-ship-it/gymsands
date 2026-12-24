import {createHash} from "node:crypto";
import {MUSCLE_ROLE_CONTRIBUTION_GUIDANCE} from "@/lib/train/muscle-intelligence/contracts";
import type {McpContext} from "./auth";
import {fail,ok} from "./tool-helpers";
import {validateAdvancedMuscleMappingEntries,type AdvancedMuscleMappingReference} from "@/lib/train/muscle-intelligence/advanced-exposure";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {Workout} from "@/types";

const schema="exercise_muscle_mapping_v2";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Actor={supabase:SupabaseClient;userId:string};
type Entry=Record<string,unknown>;
export type CustomWorkloadModel="resistance_sets"|"duration_exposure";
function model(value:unknown):CustomWorkloadModel {if(value==="duration_exposure")return value; if(value==="resistance_sets")return value; throw Error("Unknown personal exercise workload model.");}
function anatomy(entries:Readonly<ReturnType<typeof validateAdvancedMuscleMappingEntries>>) {return entries.map(entry=>({muscle_target:entry.muscleId,role:entry.role,contribution:entry.contribution,side_scope:entry.sideScope}));}

export async function createMcpCustomExercise(ctx:McpContext,input:Entry){
 if(input.confirm!==true)return fail("confirmation_required","Review and confirm the personal exercise and estimated anatomy mapping before creating it.");
 const name=typeof input.name==="string"?input.name.trim():"";
 const equipment=typeof input.equipment==="string"?input.equipment.trim():"";
 const instructions=typeof input.instructions==="string"?input.instructions.trim():"";
 const workload=input.workload_model??"resistance_sets";
 if(workload!=="resistance_sets"&&workload!=="duration_exposure")return fail("invalid_argument","Choose resistance_sets or duration_exposure.");
 const key=typeof input.idempotency_key==="string"?input.idempotency_key:"";
 if(!name||name.length>200||!equipment||equipment.length>200||!instructions||instructions.length>2000||key.trim().length<16||key.length>200)return fail("invalid_argument","Provide exercise name, equipment, instructions and stable idempotency key.");
 let entries;
 try {
   if(!Array.isArray(input.muscle_mapping)||input.muscle_mapping.length>56)throw Error();
   entries=validateAdvancedMuscleMappingEntries(input.muscle_mapping.map((raw,i)=>{
    const row=raw as Entry;
    return {muscleId:row.muscle_target,role:row.role,contribution:row.contribution,sideScope:row.side_scope,sortOrder:i+1};
   }),{requirePrimary:true});
 }catch{return fail("invalid_muscle_mapping","Use unique supported Atlas IDs, at least one primary, and side_scope bilateral, left or right. " + MUSCLE_ROLE_CONTRIBUTION_GUIDANCE);}
 const hash=createHash("sha256").update(ctx.userId+"\0"+key).digest("hex");
 const id=hash.slice(0,8)+"-"+hash.slice(8,12)+"-4"+hash.slice(13,16)+"-a"+hash.slice(17,20)+"-"+hash.slice(20,32);

 const {data,error}=await ctx.supabase.rpc("create_mcp_custom_exercise_with_workload_atomic",{p_user_id:ctx.userId,p_id:id,p_name:name,p_equipment:equipment,p_instructions:instructions,p_entries:entries,p_workload_model:workload});
 if(error?.code==="23505")return fail("duplicate_custom_exercise","A personal exercise with this name exists. Search personal exercises and reuse its exact ID or choose a distinct name.");
 if(error||!data||data.exercise_id!==id||data.exercise_name!==name||data.workload_model!==workload||typeof data.mapping_set_id!=="string"||!uuid.test(data.mapping_set_id))return fail("custom_exercise_creation_failed","Custom exercise could not be created; review its name and retry the same request.");
 return ok({ok:true,exercise_id:String(data.exercise_id),exercise_name:String(data.exercise_name),exercise_source:"custom",mapping_set_id:String(data.mapping_set_id),heatmap_mapped:workload==="resistance_sets",anatomy_mapped:true,workload_model:workload,estimated_muscle_mapping:anatomy(entries),mapping_authority:"user_confirmed_estimate"});
}

export async function loadOwnedCustomMapping(actor:Actor,id:string):Promise<(AdvancedMuscleMappingReference&{workloadModel:CustomWorkloadModel})|null>{
 if(!uuid.test(id))return null;
 const {data,error}=await actor.supabase.from("user_custom_exercise_mapping_sets").select("id,custom_exercise_id,mapping_version,schema_version,checksum,user_custom_exercises!inner(workload_model,is_global),user_custom_exercise_mapping_entries(muscle_id,role,contribution,side_scope,sort_order)").eq("user_id",actor.userId).eq("custom_exercise_id",id).eq("status","published").eq("schema_version",schema).maybeSingle();
 if(error)throw Error("Custom mapping lookup failed.");
 if(!data)return null;
 const row=data as unknown as Entry;
 const entries=validateAdvancedMuscleMappingEntries((row.user_custom_exercise_mapping_entries as Entry[]).map(x=>({muscleId:x.muscle_id,role:x.role,contribution:Number(x.contribution),sideScope:x.side_scope,sortOrder:x.sort_order})),{requirePrimary:true});
 const identity=row.user_custom_exercises as Entry;
 if(!identity||identity.is_global!==false)throw Error("Invalid personal exercise identity.");
 const workloadModel=model(identity.workload_model);
 if(row.custom_exercise_id!==id||typeof row.id!=="string"||!Number.isInteger(row.mapping_version)||typeof row.checksum!=="string"||!/^[a-f0-9]{64}$/.test(row.checksum))throw Error("Invalid owned custom mapping.");
 return {targetId:id,targetType:"custom_exercise",mappingSetId:row.id,mappingVersion:Number(row.mapping_version),schemaVersion:schema,checksum:row.checksum,entries,workloadModel};
}
export async function loadOwnedCustomExercise(actor:Actor,id:string,name:string):Promise<(Workout&{planHeatmapMapped:boolean;workloadModel:CustomWorkloadModel})|null>{
 if(!uuid.test(id))return null;
 const {data,error}=await actor.supabase.from("user_custom_exercises").select("id,name,category,target_muscle,equipment,equipment_required,muscle_category,instructions,is_global,workload_model").eq("user_id",actor.userId).eq("id",id).maybeSingle();
 if(error)throw Error("Custom exercise lookup failed.");
 if(!data||data.id!==id||data.is_global!==false||data.name!==name.trim())return null;
 const mapping=await loadOwnedCustomMapping(actor,id);
 if(!mapping)return null;
 if(model(data.workload_model)!==mapping.workloadModel)throw Error("Personal exercise workload mismatch.");
 return {...data,planHeatmapMapped:mapping.workloadModel==="resistance_sets",workloadModel:mapping.workloadModel} as unknown as Workout&{planHeatmapMapped:boolean;workloadModel:CustomWorkloadModel};
}

export async function searchMcpCustomExercises(ctx:McpContext,input:Entry){
 const query=typeof input.query==="string"?input.query.trim():"";
 if(!query||query.length>200)return fail("invalid_argument","Provide a personal exercise name.");
 const limit=Math.min(20,Math.max(1,Math.floor(Number(input.limit??10))));
 const escaped=query.replace(/[\\%_]/g,"\\$&");
 const {data,error}=await ctx.supabase.from("user_custom_exercises").select("id,name,equipment,target_muscle,workload_model").eq("user_id",ctx.userId).eq("is_global",false).ilike("name",`%${escaped}%`).order("name").limit(limit+1);
 if(error)return fail("custom_exercise_search_failed","Personal exercise lookup failed.");
 const exercises=await Promise.all((data??[]).slice(0,limit).map(async row=>{
   const mapping=await loadOwnedCustomMapping(ctx,row.id);
   return {exercise_id:row.id,exercise_name:row.name,exercise_source:"custom",equipment:row.equipment??"Not specified",target_muscle:row.target_muscle??"Not specified",heatmap_mapped:Boolean(mapping&&mapping.workloadModel==="resistance_sets"),anatomy_mapped:Boolean(mapping),workload_model:model(row.workload_model),estimated_muscle_mapping:mapping?anatomy(mapping.entries):[],mapping_authority:mapping?"personal_estimate":"unmapped"};
 }));
 return ok({ok:true,has_more:(data?.length??0)>limit,exercises});
}

export async function identifyOwnedPlanExercises(actor:Actor,rows:Entry[]){
 const ids=[...new Set(rows.map(row=>row.source_workout_id).filter((id):id is string=>typeof id==="string"&&uuid.test(id)))];
 if(!ids.length)return rows;
 const customIds=new Map<string,CustomWorkloadModel>();
 for(let offset=0;offset<ids.length;offset+=100){
   const {data,error}=await actor.supabase.from("user_custom_exercises").select("id,workload_model").eq("user_id",actor.userId).eq("is_global",false).in("id",ids.slice(offset,offset+100));
   if(error)throw Error("Unable to verify personal exercise identities in this plan.");
   for(const row of data??[])customIds.set(row.id,model(row.workload_model));
 }
 const mappings=new Map<string,string>();
 const ownedIds=[...customIds.keys()];
 for(let offset=0;offset<ownedIds.length;offset+=100){
   const {data,error}=await actor.supabase.from("user_custom_exercise_mapping_sets").select("id,custom_exercise_id,checksum").eq("user_id",actor.userId).eq("status","published").eq("schema_version",schema).in("custom_exercise_id",ownedIds.slice(offset,offset+100));
   if(error)throw Error("Unable to verify personal exercise mappings in this plan.");
   for(const row of data??[])if(typeof row.id==="string"&&uuid.test(row.id)&&/^[a-f0-9]{64}$/.test(row.checksum))mappings.set(row.custom_exercise_id,row.id);
 }
 return rows.map(row=>{
   if(typeof row.source_workout_id!=="string"||!customIds.has(row.source_workout_id))return row;
   const id=row.source_workout_id,workload=customIds.get(id),mappingSetId=mappings.get(id);
   return {...row,exercise_id:id,exercise_source:"custom",workload_model:workload,anatomy_mapped:Boolean(mappingSetId),heatmap_mapped:Boolean(mappingSetId&&workload==="resistance_sets"),...(mappingSetId?{mapping_set_id:mappingSetId}:{})};
 });
}
