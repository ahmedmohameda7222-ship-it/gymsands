import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpContext } from "./auth";
import { executeMcpTool, mcpTools } from "./public-surface";
import { validateMcpToolInput } from "./safety";
import type { LibraryActivityDetail, LibraryProviderMeta } from "@/lib/activity-catalog/library-types";

const providers = vi.hoisted(() => ({
  legacy: { searchActivities: vi.fn(), getActivity: vi.fn() },
  v2: { searchActivities: vi.fn(), getActivityByIdentifier: vi.fn() },
}));
vi.mock("@/lib/integrations/env", () => ({ serverEnv: { plaivraActivityCatalogMode: "library_v2" } }));
vi.mock("@/services/activity-catalog/server/selector", () => ({ createActivityCatalogProvider: () => providers.legacy }));
vi.mock("@/services/activity-catalog/server/library-selector", () => ({ createLibraryActivityProvider: () => providers.v2 }));
const id = "760f16b5-28d9-57ea-a2cd-e820197f5e72";
const revisionId = "22222222-2222-4222-8222-222222222222";
const release = {id:"88888888-8888-4888-8888-888888888888",version:"candidate",checksum:"a".repeat(64)};
const catalog = {id:"99999999-9999-4999-8999-999999999999",version:"candidate",checksum:"b".repeat(64)};
const meta: LibraryProviderMeta = { apiVersion:"v2",locale:"en",source:"library_v2",degraded:false,libraryRelease:{...release,publishedAt:"2026-12-24",strengthSemanticFingerprint:"fixture"},catalogRelease:catalog };
const chest: LibraryActivityDetail = { id, revisionId, revisionNumber:2,revisionLifecycle:"in_review",domain:"strength",slug:"converging_chest_press_machine",name:"Converging Chest Press Machine",shortDescription:null,instructions:[{order:1,text:"Verified instruction"}],difficulty:null,movementPattern:null,activityType:{slug:"strength",name:"Strength"},membership:{kind:"owned",visibility:"default",domainPriority:1,primaryDomain:true},aliases:[],equipment:[{slug:"machine",name:"Machine",requirement:"required"}],coverage:[{muscleName:"Chest",role:"primary"}],executionProfiles:[],bodyEffects:[],heatMap:{policy:"required",mappingProfileId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",mappingSchemaVersion:"exercise_muscle_mapping_v2",mappingProfileVersion:1,mappingChecksum:"c".repeat(64),taxonomy:{key:"main_muscle_intelligence",version:"advanced_visible_v1"},workloadModel:{key:"resistance_sets",version:"v1"},mapping:[{muscleId:"pectoralis.middle",role:"primary",contribution:1,sideScope:"bilateral"}]},authority:{libraryRelease:release,catalogRelease:catalog,activityId:id,revisionId,revisionNumber:2}};
function context(){const rpc=vi.fn(async (_name:string,args:{p_plan:{days:unknown[]}})=>({data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:args.p_plan.days},error:null}));const ctx={supabase:{rpc},userId:"22222222-2222-4222-8222-222222222222",connectionId:"33333333-3333-4333-8333-333333333333",scopes:["plaivra.full_access"],profile:{id:"22222222-2222-4222-8222-222222222222",role:"member"}} as unknown as McpContext;return{ctx,rpc};}
function plan(exercise:Record<string,unknown>){return{name:"Synthetic",start_date:"2026-12-28",activate:true,days:[{day_name:"Upper",day_number:1,weekday:"Monday",exercises:[{sets:2,reps:"10",rest_seconds:75,...exercise}]}]};}
beforeEach(()=>{vi.clearAllMocks();providers.legacy.searchActivities.mockResolvedValue({data:{activities:[],pagination:{nextOffset:null}},meta:{degraded:false,source:"legacy"}});providers.v2.searchActivities.mockResolvedValue({data:[chest],pagination:{limit:50,returned:1,nextCursor:null},meta});providers.v2.getActivityByIdentifier.mockResolvedValue({data:chest,meta});});
describe("MCP uses the active Library V2 release instead of empty legacy workouts",()=>{
  it("keeps older name-only clients valid and allows an explicit supported Library domain", async()=>{
    const tool=mcpTools.find(item=>item.name==="search_exercises")!;
    expect(validateMcpToolInput(tool,{query:"Chest Press"}).success).toBe(true);
    expect(validateMcpToolInput(tool,{query:"Rotation",domain:"mobility"}).success).toBe(true);
    expect(validateMcpToolInput(tool,{query:"Rotation",domain:"invented"}).success).toBe(false);
    const{ctx}=context();await executeMcpTool(ctx,"search_exercises",{query:"Rotation",domain:"mobility"});
    expect(providers.v2.searchActivities).toHaveBeenCalledWith(expect.objectContaining({domain:"mobility"}));
  });
  it("finds the released machine-push exercise without borrowing a Pilates name",async()=>{const{ctx,rpc}=context();const result=await executeMcpTool(ctx,"search_exercises",{query:chest.name});expect(result.structuredContent).toMatchObject({ok:true,exercises:[{exercise_id:id,exercise_name:chest.name,heatmap_mapped:true}]});expect(providers.legacy.searchActivities).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();});
  it("saves the exact canonical ID and reports usable resistance-set mapping",async()=>{const{ctx,rpc}=context();const result=await executeMcpTool(ctx,"create_custom_workout_plan",plan({exercise_name:chest.name}));expect(result.structuredContent).toMatchObject({ok:true,mapped_exercises_count:1,unmapped_exercises_count:0});expect(rpc).toHaveBeenCalledWith("create_workout_plan_atomic",expect.objectContaining({p_plan:expect.objectContaining({days:[expect.objectContaining({exercises:[expect.objectContaining({source_workout_id:id,exercise_name:chest.name,sets:2,reps:"10",rest_seconds:75})]})]})}));});
  it("never persists ambiguous or mismatched identities",async()=>{const{ctx,rpc}=context();providers.v2.searchActivities.mockResolvedValueOnce({data:[chest,{...chest,id:"55555555-5555-4555-8555-555555555555"}],pagination:{limit:50,returned:2,nextCursor:null},meta});const result=await executeMcpTool(ctx,"create_custom_workout_plan",plan({exercise_name:chest.name}));expect(result.structuredContent).toMatchObject({ok:false,code:"exercise_ambiguous"});expect(rpc).not.toHaveBeenCalled();});
  it("rejects degraded V2 fallback without writing",async()=>{const{ctx,rpc}=context();providers.v2.searchActivities.mockResolvedValueOnce({data:[chest],pagination:{limit:50,returned:1,nextCursor:null},meta:{...meta,degraded:true}});const result=await executeMcpTool(ctx,"create_custom_workout_plan",plan({exercise_name:chest.name}));expect(result.structuredContent).toMatchObject({ok:false,code:"exercise_catalog_unavailable"});expect(rpc).not.toHaveBeenCalled();});
});
