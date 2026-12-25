import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import type { LibraryActivityDetail, LibraryProviderMeta } from "@/lib/activity-catalog/library-types";
import { LibraryProviderError } from "@/services/activity-catalog/server/library-errors";

const mocks=vi.hoisted(()=>({getActivityByIdentifier:vi.fn(),requireEligibleUser:vi.fn(),rateLimit:vi.fn(),logOperationalEvent:vi.fn()}));
vi.mock("@/lib/integrations/env",()=>({requireEligibleUser:mocks.requireEligibleUser,serverEnv:{plaivraActivityCatalogMode:"library_v2"}}));
vi.mock("@/lib/integrations/rate-limit",()=>({rateLimit:mocks.rateLimit}));
vi.mock("@/services/activity-catalog/server/library-selector",()=>({createLibraryActivityProvider:()=>({getActivityByIdentifier:mocks.getActivityByIdentifier})}));
vi.mock("@/lib/observability/structured-log",()=>({logOperationalEvent:mocks.logOperationalEvent}));
import { GET } from "./route";
const id="760f16b5-28d9-57ea-a2cd-e820197f5e72";
const other="f5a01df3-3025-55d5-ae52-b560d2d4a189";
const revisionId="22222222-2222-4222-8222-222222222222";
const release={id:"88888888-8888-4888-8888-888888888888",version:"candidate",checksum:"a".repeat(64)};
const catalog={id:"99999999-9999-4999-8999-999999999999",version:"candidate",checksum:"b".repeat(64)};
const meta:LibraryProviderMeta={apiVersion:"v2",locale:"en",source:"library_v2",degraded:false,libraryRelease:{...release,publishedAt:"2026-12-24",strengthSemanticFingerprint:"fixture"},catalogRelease:catalog};
function detail(activityId:string,model:string):LibraryActivityDetail {
  return {id:activityId,revisionId,revisionNumber:1,revisionLifecycle:"in_review",name:"Fixture",slug:"fixture",domain:"strength",shortDescription:null,instructions:[],difficulty:null,movementPattern:null,membership:{kind:"owned",visibility:"default",domainPriority:1,primaryDomain:true},aliases:[],equipment:[],coverage:[],executionProfiles:[],bodyEffects:[],authority:{libraryRelease:release,catalogRelease:catalog,activityId,revisionId,revisionNumber:1},heatMap:{policy:"required",mappingProfileId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",mappingSchemaVersion:"exercise_muscle_mapping_v2",mappingProfileVersion:1,mappingChecksum:"c".repeat(64),taxonomy:{key:"main_muscle_intelligence",version:"advanced_visible_v1"},workloadModel:{key:model,version:"v1"},mapping:[{muscleId:"pectoralis.middle",role:"primary",contribution:1,sideScope:"bilateral"}]}};
}
const request=(ids:string)=>new Request("https://app.plaivra.com/api/activity-catalog/library-plan-mappings?ids="+encodeURIComponent(ids),{headers:{Authorization:"Bearer fixture"}});
beforeEach(()=>{vi.clearAllMocks();mocks.rateLimit.mockReturnValue(null);mocks.requireEligibleUser.mockResolvedValue({supabase:{from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:null,error:null})})},user:{id:"fixture"}});mocks.getActivityByIdentifier.mockImplementation(async (key:string)=>({data:detail(key,key===id?"resistance_sets":"duration_exposure"),meta}));});
describe("authenticated Library plan heatmap read",()=>{
  it("deduplicates identities and includes only authoritative resistance mappings",async()=>{const r=await GET(request([id,id,other].join(",")));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({mappings:{[id]:{targetId:id,entries:[{muscleId:"pectoralis.middle",sortOrder:1}]},[other]:null}});expect(mocks.getActivityByIdentifier).toHaveBeenCalledTimes(2);});
  it("returns an owned custom mapping directly without global lookup",async()=>{const eq=vi.fn((_key:string,_value:string)=>chain);const chain={select(){return this},eq,maybeSingle:async()=>({data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",custom_exercise_id:id,user_custom_exercises:{workload_model:"resistance_sets",is_global:false},mapping_version:1,checksum:"d".repeat(64),user_custom_exercise_mapping_entries:[{muscle_id:"deltoid.lateral",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]},error:null})};mocks.requireEligibleUser.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from:()=>chain}});const response=await GET(request(id));expect(await response.json()).toMatchObject({mappings:{[id]:{targetType:"custom_exercise",entries:[{muscleId:"deltoid.lateral"}]}}});expect(eq).toHaveBeenCalledWith("user_id","fixture");expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();});
  it("keeps timed personal anatomy out of resistance load but permits explicit owner preview",async()=>{
 const chain={select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",custom_exercise_id:id,user_custom_exercises:{workload_model:"duration_exposure",is_global:false},mapping_version:1,checksum:"d".repeat(64),user_custom_exercise_mapping_entries:[{muscle_id:"deltoid.lateral",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]},error:null})};
 mocks.requireEligibleUser.mockResolvedValue({user:{id:"fixture"},supabase:{from:()=>chain}});
 expect(await (await GET(request(id))).json()).toEqual({mappings:{[id]:null}});
 const preview=new Request(request(id).url+"&anatomy=1",{headers:{Authorization:"Bearer fixture"}});
 expect(await(await GET(preview)).json()).toMatchObject({mappings:{[id]:{targetType:"custom_exercise",entries:[{muscleId:"deltoid.lateral"}]}}});
 expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();
 });
  it("rejects malformed or oversized identity lists without catalog access",async()=>{expect((await GET(request("not-a-uuid"))).status).toBe(400);const ids=Array.from({length:51},(_,i)=>"00000000-0000-4000-8000-"+i.toString().padStart(12,"0"));expect((await GET(request(ids.join(",")))).status).toBe(400);expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();});
  it("requires an eligible user",async()=>{mocks.requireEligibleUser.mockResolvedValueOnce(NextResponse.json({error:"Unauthorized"},{status:401}));expect((await GET(request(id))).status).toBe(401);expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();});
  it("does not claim mapping for mismatched identity, stale release, or unavailable catalog",async()=>{mocks.getActivityByIdentifier.mockResolvedValueOnce({data:detail(other,"resistance_sets"),meta});const mismatch=await GET(request(id));expect(await mismatch.json()).toEqual({mappings:{[id]:null}});mocks.getActivityByIdentifier.mockResolvedValueOnce({data:detail(id,"resistance_sets"),meta:{...meta,degraded:true}});expect(await (await GET(request(id))).json()).toEqual({mappings:{[id]:null}});mocks.getActivityByIdentifier.mockRejectedValueOnce(new LibraryProviderError("catalog_not_found"));expect(await (await GET(request(id))).json()).toEqual({mappings:{}});});
});

it("reads the current published mapping for an exact provider-linked legacy exercise, not the retired static mapping",async()=>{
 const legacyId="28438f5c-0119-5620-97f9-e87a2e3ba42f";
 const mappingId="22222222-2222-4222-8222-222222222222";
 const row={id:mappingId,exercise_id:legacyId,mapping_version:3,schema_version:"exercise_muscle_mapping_v2",checksum:"e".repeat(64),exercises:{is_global:true,is_approved:true},exercise_muscle_mapping_entries:[{muscle_id:"latissimus.middle",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]};
 const from=vi.fn((table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:table==="exercise_muscle_mapping_sets"?row:null,error:null})}));
 mocks.requireEligibleUser.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from}});
 const res=await GET(request(legacyId));
 expect(await res.json()).toMatchObject({mappings:{[legacyId]:{mappingSetId:mappingId,targetId:legacyId,mappingVersion:3,entries:[{muscleId:"latissimus.middle"}]}}});
 expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();
});

it("uses the verified local Library mirror for exact strength identities even when the catalog is unavailable",async()=>{
 const mappingId="22222222-2222-4222-8222-222222222222";
 const source=`library_v2:e6dc6eaf-aba2-5be5-b089-331aeee4f023:revision:${revisionId}:profile:${mappingId}:version:1:remote_checksum:${"c".repeat(64)}:item_checksum:${"d".repeat(64)}`;
 const row={id:mappingId,exercise_id:id,mapping_version:1,schema_version:"exercise_muscle_mapping_v2",checksum:"e".repeat(64),source,exercises:{is_global:true,is_approved:true,source:"plaivra_library_v2",source_id:id},exercise_muscle_mapping_entries:[{muscle_id:"pectoralis.middle",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]};
 const from=vi.fn((table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:table==="exercise_muscle_mapping_sets"?row:null,error:null})}));
 mocks.requireEligibleUser.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from}});
 mocks.getActivityByIdentifier.mockRejectedValueOnce(new LibraryProviderError("catalog_network_error"));
 const res=await GET(request(id));
 expect(await res.json()).toMatchObject({mappings:{[id]:{targetId:id,mappingSetId:mappingId,entries:[{muscleId:"pectoralis.middle"}]}}});
 expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();
});

it("does not trust an ordinary global row or mismatched mirror identity",async()=>{
 const row={id:"22222222-2222-4222-8222-222222222222",exercise_id:id,mapping_version:1,schema_version:"exercise_muscle_mapping_v2",checksum:"e".repeat(64),source:"ordinary local mapping",exercises:{is_global:true,is_approved:true,source:"plaivra_library_v2",source_id:other},exercise_muscle_mapping_entries:[{muscle_id:"pectoralis.middle",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]};
 mocks.requireEligibleUser.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:table==="exercise_muscle_mapping_sets"?row:null,error:null})})}});
 mocks.getActivityByIdentifier.mockRejectedValueOnce(new LibraryProviderError("catalog_network_error"));
 expect(await(await GET(request(id))).json()).toEqual({mappings:{[id]:null}});
 expect(mocks.getActivityByIdentifier).toHaveBeenCalledWith(id,{locale:"en"});
});

it("resolves the reviewed provider alias to its canonical published mirror while preserving the requested identity",async()=>{
 const providerId="0ee93d25-ad3a-46a1-b3d8-d94a7d04ecb2";
 const {getReviewedAdvancedMappingByProviderActivityId}=await import("@/lib/train/muscle-intelligence/advanced-mapping-registry");
 const canonical=getReviewedAdvancedMappingByProviderActivityId(providerId)!.reference.targetId;
 const mappingId="22222222-2222-4222-8222-222222222222";
 const row={id:mappingId,exercise_id:canonical,mapping_version:3,schema_version:"exercise_muscle_mapping_v2",checksum:"e".repeat(64),source:`library_v2:e6dc6eaf-aba2-5be5-b089-331aeee4f023:revision:${revisionId}:profile:${mappingId}:version:1:remote_checksum:${"c".repeat(64)}:item_checksum:${"d".repeat(64)}`,exercises:{is_global:true,is_approved:true,source:"plaivra_curated",source_id:"legacy"},exercise_muscle_mapping_entries:[{muscle_id:"latissimus.middle",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]};
 mocks.requireEligibleUser.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:table==="exercise_muscle_mapping_sets"?row:null,error:null})})}});
 expect(await(await GET(request(providerId))).json()).toMatchObject({mappings:{[providerId]:{targetId:providerId,mappingSetId:mappingId,mappingVersion:3}}});
 expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();
});
