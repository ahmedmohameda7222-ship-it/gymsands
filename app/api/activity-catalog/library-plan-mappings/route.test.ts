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
beforeEach(()=>{vi.clearAllMocks();mocks.rateLimit.mockReturnValue(null);mocks.requireEligibleUser.mockResolvedValue({supabase:{},user:{id:"fixture"}});mocks.getActivityByIdentifier.mockImplementation(async (key:string)=>({data:detail(key,key===id?"resistance_sets":"duration_exposure"),meta}));});
describe("authenticated Library plan heatmap read",()=>{
  it("deduplicates identities and includes only authoritative resistance mappings",async()=>{const r=await GET(request([id,id,other].join(",")));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({mappings:{[id]:{targetId:id,entries:[{muscleId:"pectoralis.middle",sortOrder:1}]},[other]:null}});expect(mocks.getActivityByIdentifier).toHaveBeenCalledTimes(2);});
  it("rejects malformed or oversized identity lists without catalog access",async()=>{expect((await GET(request("not-a-uuid"))).status).toBe(400);const ids=Array.from({length:51},(_,i)=>"00000000-0000-4000-8000-"+i.toString().padStart(12,"0"));expect((await GET(request(ids.join(",")))).status).toBe(400);expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();});
  it("requires an eligible user",async()=>{mocks.requireEligibleUser.mockResolvedValueOnce(NextResponse.json({error:"Unauthorized"},{status:401}));expect((await GET(request(id))).status).toBe(401);expect(mocks.getActivityByIdentifier).not.toHaveBeenCalled();});
  it("does not claim mapping for mismatched identity, stale release, or unavailable catalog",async()=>{mocks.getActivityByIdentifier.mockResolvedValueOnce({data:detail(other,"resistance_sets"),meta});const mismatch=await GET(request(id));expect(await mismatch.json()).toEqual({mappings:{[id]:null}});mocks.getActivityByIdentifier.mockResolvedValueOnce({data:detail(id,"resistance_sets"),meta:{...meta,degraded:true}});expect(await (await GET(request(id))).json()).toEqual({mappings:{[id]:null}});mocks.getActivityByIdentifier.mockRejectedValueOnce(new LibraryProviderError("catalog_not_found"));expect(await (await GET(request(id))).json()).toEqual({mappings:{}});});
});
