import {loadOwnedCustomMapping} from "@/lib/mcp/custom-exercise";
import { libraryJson, rejectUnknown, withLibraryRoute } from "../_library-shared";
import { asLibraryProviderError } from "@/services/activity-catalog/server/library-errors";
import { hasVerifiedLibraryAuthority, libraryPlanMapping } from "@/lib/train/muscle-intelligence/library-plan-mapping";
import { getReviewedAdvancedMappingByProviderActivityId, isReviewedProviderLinkedExerciseId } from "@/lib/train/muscle-intelligence/advanced-mapping-registry";
import { validateAdvancedMuscleMappingEntries,type AdvancedMuscleMappingReference } from "@/lib/train/muscle-intelligence/advanced-exposure";
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readPublishedMapping(supabase:SupabaseClient,requestedId:string,canonicalId:string,requireMirror:boolean):Promise<AdvancedMuscleMappingReference|null>{
  const {data,error}=await supabase.from("exercise_muscle_mapping_sets")
    .select("id,exercise_id,mapping_version,schema_version,checksum,source,exercises!inner(is_global,is_approved,source,source_id),exercise_muscle_mapping_entries(muscle_id,role,contribution,side_scope,sort_order)")
    .eq("exercise_id",canonicalId).eq("status","published").eq("schema_version","exercise_muscle_mapping_v2")
    .eq("exercises.is_global",true).eq("exercises.is_approved",true).maybeSingle();
  if(error)throw Error("Published mapping lookup failed.");
  const row=data as unknown as {id:string;exercise_id:string;mapping_version:number;schema_version:string;checksum:string;source:string;exercises:{is_global:boolean;is_approved:boolean;source:string;source_id:string};exercise_muscle_mapping_entries:Array<{muscle_id:string;role:string;contribution:number;side_scope:string;sort_order:number}>}|null;
  if(!row||row.exercise_id!==canonicalId||!UUID.test(row.id)||row.exercises?.is_global!==true||row.exercises?.is_approved!==true
    ||row.schema_version!=="exercise_muscle_mapping_v2"||!Number.isSafeInteger(row.mapping_version)||row.mapping_version<1||!/^[a-f0-9]{64}$/.test(row.checksum))return null;
  if(requireMirror){
    const provenance=/^library_v2:([0-9a-f-]{36}):revision:([0-9a-f-]{36}):profile:([0-9a-f-]{36}):version:([1-9]\d*):remote_checksum:[0-9a-f]{64}:item_checksum:[0-9a-f]{64}$/i.exec(row.source??"");
    if(!provenance||!UUID.test(provenance[1])||!UUID.test(provenance[2])||provenance[3]!==row.id)return null;
    // New mirror identities must match the exact canonical provider ID. The nine
    // legacy aliases are resolved only via the reviewed provider registry.
    if(canonicalId===requestedId&&(row.exercises.source!=="plaivra_library_v2"||row.exercises.source_id!==requestedId))return null;
  }
  const entries=validateAdvancedMuscleMappingEntries(row.exercise_muscle_mapping_entries.map(e=>({muscleId:e.muscle_id,role:e.role,contribution:Number(e.contribution),sideScope:e.side_scope,sortOrder:e.sort_order})),{requirePrimary:true});
  return {targetId:requestedId,targetType:"global_exercise",mappingSetId:row.id,mappingVersion:row.mapping_version,schemaVersion:"exercise_muscle_mapping_v2",checksum:row.checksum,entries};
}

/** Read-only, authenticated, bounded lookup of public anatomy by exact plan identities.
 *  Existing legacy rows keep their reviewed mapping when V2 has no matching identity.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const ids = [...new Set((url.searchParams.get("ids") ?? "").split(",").map(id=>id.trim().toLowerCase()))];
  const anatomy=url.searchParams.get("anatomy")==="1";
  if ((url.searchParams.has("anatomy")&&(!anatomy||ids.length!==1))||rejectUnknown(url,["ids","anatomy"]) || ids.length>50 || ids.some(id=>!UUID.test(id))) {
    return libraryJson({error:"The catalog request is invalid.",code:"catalog_bad_request"},400);
  }
  return withLibraryRoute(request,"library_plan_mappings",async (provider,context)=>{
    const mappings: Record<string,AdvancedMuscleMappingReference|null> = {};
    for(let offset=0;offset<ids.length;offset+=4) {
      await Promise.all(ids.slice(offset,offset+4).map(async id=>{
        try {
          const custom=await loadOwnedCustomMapping({supabase:context.supabase,userId:context.user.id},id);
          if(custom){const {workloadModel,...reference}=custom;mappings[id]=anatomy||workloadModel==="resistance_sets"?reference:null;return;}
          if(isReviewedProviderLinkedExerciseId(id)){mappings[id]=await readPublishedMapping(context.supabase,id,id,false);return;}
          // The exact published strength release has a verified local mirror.
          // Prefer the same published reference used by session freezing; avoid
          // fetching external details for every already-linked exercise.
          const canonicalId=getReviewedAdvancedMappingByProviderActivityId(id)?.reference.targetId??id;
          const mirrored=await readPublishedMapping(context.supabase,id,canonicalId,true).catch(()=>null);
          if(mirrored){mappings[id]=mirrored;return;}
          const result=await provider.getActivityByIdentifier(id,{locale:"en"});
          if(result.meta.source==="legacy"&&!result.meta.degraded) return;
          mappings[id] = result.data.id===id&&hasVerifiedLibraryAuthority(result.data,result.meta)
            ? libraryPlanMapping(result.data,result.meta) : null;
        } catch(error) {
          if(asLibraryProviderError(error).code!=="catalog_not_found") mappings[id]=null;
        }
      }));
    }
    return {body:{mappings},count:Object.keys(mappings).length};
  });
}
