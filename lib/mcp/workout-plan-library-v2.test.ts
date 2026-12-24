import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveProgramPhaseExercises } from "@/services/workouts/program-phases/server";
import { normalizeProgramPhases } from "@/lib/workouts/program-phases";
import type { McpContext } from "./auth";
import { executeMcpTool, mcpTools } from "./public-surface";
import { validateMcpToolInput, sanitizeMcpToolResult, validateMcpToolOutput } from "./safety";
import { LibraryProviderError } from "@/services/activity-catalog/server/library-errors";
import { HttpLibraryActivityProvider } from "@/services/activity-catalog/server/library-http-provider";
import type { LibraryActivityDetail, LibraryProviderMeta } from "@/lib/activity-catalog/library-types";

const providers = vi.hoisted(() => ({
  legacy: { searchActivities: vi.fn(), getActivity: vi.fn() },
  v2: { searchActivities: vi.fn(), getActivityByIdentifier: vi.fn(), getActivity:vi.fn() },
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
beforeEach(()=>{vi.clearAllMocks();providers.legacy.searchActivities.mockResolvedValue({data:{activities:[],pagination:{nextOffset:null}},meta:{degraded:false,source:"legacy"}});providers.v2.searchActivities.mockResolvedValue({data:[chest],pagination:{limit:50,returned:1,nextCursor:null},meta});providers.v2.getActivityByIdentifier.mockResolvedValue({data:chest,meta});providers.v2.getActivity.mockResolvedValue({data:chest,meta});});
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

describe("production-shaped exercise search response", () => {
  const searchTool = mcpTools.find(item => item.name === "search_exercises")!;
  const detail = {...chest, coverage: [], heatMap: {...chest.heatMap!,
    mapping: [{muscleId:"pectoralis.middle",role:"primary",contribution:1,sideScope:"bilateral",muscleName:"Middle pectoralis",broadGroup:"chest"}]}};
  function httpFixture(candidate: Record<string,unknown>, semantic: Record<string,unknown>, queryMatches: (query:string|null)=>boolean = ()=>true) {
    const fetchImpl = vi.fn(async (url:URL) => {
      const isSearch = url.pathname.endsWith("/activities");
      const data = isSearch ? (queryMatches(url.searchParams.get("query")) ? [candidate] : []) : semantic;
      return new Response(JSON.stringify({data,meta,...(isSearch?{pagination:{limit:20,returned:(data as unknown[]).length,nextCursor:null}}:{})}));
    });
    const http = new HttpLibraryActivityProvider({baseUrl:"https://catalog.example",apiKey:"fixture",fetchImpl:fetchImpl as unknown as typeof fetch});
    providers.v2.searchActivities.mockImplementation(http.searchActivities.bind(http));
    providers.v2.getActivity.mockImplementation(http.getActivity.bind(http));
    return fetchImpl;
  }
  it("hydrates a real list projection and returns canonical ID, primary muscle and verified heatmap through the sanitizer", async () => {
    const list = {...chest,coverage:[],heatMap:undefined,authority:undefined};
    httpFixture(list,detail);
    const {ctx,rpc}=context();
    const result = sanitizeMcpToolResult(await executeMcpTool(ctx,"search_exercises",{query:"Chest Press",limit:5}),searchTool.outputSchema);
    expect(validateMcpToolOutput(searchTool,result)).toMatchObject({success:true});
    expect(result.structuredContent).toMatchObject({ok:true,exercises:[{exercise_id:id,exercise_name:chest.name,target_muscle:"Middle pectoralis",heatmap_mapped:true}]});
    expect(rpc).not.toHaveBeenCalled();
  });
  it("returns an explicit missing equipment description and no resistance heatmap for a timed activity", async () => {
    const mobility = {...chest,domain:"mobility",name:"Hip Mobilization",equipment:[],coverage:[],heatMap:{policy:"not_applicable"}};
    httpFixture({...mobility,authority:undefined,heatMap:undefined},mobility);
    const {ctx}=context();
    const result=sanitizeMcpToolResult(await executeMcpTool(ctx,"search_exercises",{query:"Hip Mobilization",domain:"mobility",limit:5}),searchTool.outputSchema);
    expect(validateMcpToolOutput(searchTool,result)).toMatchObject({success:true});
    expect(result.structuredContent).toMatchObject({ok:true,exercises:[{exercise_id:id,exercise_name:"Hip Mobilization",equipment:"Not specified by Exercise Library",target_muscle:"Not applicable",heatmap_mapped:false}]});
  });
  it("finds reordered and punctuation-varied terms without auto-selecting an exercise for a plan",async()=>{
    const row={...detail,name:"Chest-Supported Row Machine",slug:"chest_supported_row_machine"};
    httpFixture({...row,authority:undefined,heatMap:undefined},row,q=>q==="supported");
    const {ctx,rpc}=context();
    const result=sanitizeMcpToolResult(await executeMcpTool(ctx,"search_exercises",{query:"Machine Chest Supported Row",limit:5}),searchTool.outputSchema);
    expect(result.structuredContent).toMatchObject({ok:true,exercises:[{exercise_id:id,exercise_name:row.name}]});
    expect(validateMcpToolOutput(searchTool,result).success).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not manufacture a match for an absent variant in the requested domain", async()=>{
    const row={...detail,name:"Standing Dumbbell Curl",slug:"standing_dumbbell_curl"};
    const fetchImpl=httpFixture({...row,authority:undefined,heatMap:undefined},row,q=>q==="biceps");
    const {ctx,rpc}=context();
    const result=await executeMcpTool(ctx,"search_exercises",{query:"Seated Dumbbell Biceps Curl",domain:"strength",limit:5});
    expect(result.structuredContent).toEqual({ok:true,exercises:[],has_more:false});
    expect(fetchImpl.mock.calls.every(([url])=>url.pathname.startsWith("/v2/library-domains/strength/"))).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("stops a throttled detail lookup instead of retrying it", async()=>{
    const {ctx}=context();
    providers.v2.searchActivities.mockResolvedValueOnce({data:[{...chest,authority:undefined,heatMap:undefined}],pagination:{limit:5,returned:1,nextCursor:null},meta});
    providers.v2.getActivity.mockRejectedValueOnce(new LibraryProviderError("catalog_rate_limited"));
    const result=await executeMcpTool(ctx,"search_exercises",{query:chest.name,limit:5});
    expect(result.structuredContent).toMatchObject({ok:false,code:"exercise_catalog_rate_limited"});
    expect(providers.v2.getActivity).toHaveBeenCalledOnce();
  });
  it("fails closed if the detail identity no longer matches the list's release revision",async()=>{
    httpFixture({...chest,authority:undefined,heatMap:undefined}, {...detail,revisionId:"55555555-5555-4555-8555-555555555555"});
    const {ctx,rpc}=context();
    expect((await executeMcpTool(ctx,"search_exercises",{query:"Chest Press"})).structuredContent).toMatchObject({ok:false,code:"exercise_catalog_unavailable"});
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("phased MCP creation contract",()=>{
 const tool=mcpTools.find(x=>x.name==="create_custom_workout_plan")!;
 const day=(n:number,weekday:string)=>({day_number:n,day_name:weekday,weekday,exercises:[{exercise_id:id,exercise_name:chest.name,sets:3,reps:"10",target_rir:4}]});
 const input={name:"Synthetic phases",start_date:"2026-12-28",activate:false,duration_weeks:8,idempotency_key:"synthetic-phase-test-0001",phases:[{phase_number:1,name:"Return",duration_weeks:2,target_rir:4,days:[day(1,"monday"),day(2,"tuesday"),day(3,"thursday")]},{phase_number:2,name:"Build",duration_weeks:6,requires_recovery_approval:true,days:[day(1,"monday"),day(2,"tuesday"),day(3,"wednesday"),day(4,"thursday")]}]};
 it("passes the exact MACRO phase graph with canonical identities and closed response",async()=>{
  const{ctx,rpc}=context();rpc.mockImplementation(async (_name,args)=>{
   const p=args.p_plan as unknown as {phases:Array<Record<string,unknown>&{days:Array<Record<string,unknown>>}>};
   return {data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:[],scheduled_sessions_created:0,phases:p.phases.map(phase=>({...phase,days:phase.days.map(day=>({...day,phase_day_number:day.day_number}))}))},error:null};
  });
  const checked=validateMcpToolInput(tool,input);expect(checked.success).toBe(true);
  const saved=await executeMcpTool(ctx,tool.name,input);
  expect(saved.structuredContent).toMatchObject({ok:true,phase_count:2,planned_sessions_count:30,scheduled_sessions_count:0,pending_phase_count:1,mapped_exercises_count:7});
  expect(validateMcpToolOutput(tool,sanitizeMcpToolResult(saved,tool.outputSchema)).success).toBe(true);
  expect(rpc).toHaveBeenCalledWith("create_workout_program_atomic",expect.objectContaining({p_activate:false,p_schedule_start_date:"2026-12-28",p_plan:expect.objectContaining({idempotency_key:input.idempotency_key})}));
 });
 it("rejects duplicate weekdays and mixed phase/weekly structures before any DB write",async()=>{
  const{ctx,rpc}=context();const duplicate=structuredClone(input);duplicate.phases[1].days[1].weekday=" Monday ";
  expect((await executeMcpTool(ctx,tool.name,duplicate)).structuredContent).toMatchObject({ok:false,code:"invalid_argument"});
  expect((await executeMcpTool(ctx,tool.name,{...input,days:[day(1,"Monday")]})).structuredContent).toMatchObject({ok:false,code:"invalid_argument"});
  expect(rpc).not.toHaveBeenCalled();
 });
 it("refuses a progression mutation without explicit confirmation",async()=>{
  const{ctx,rpc}=context();const result=await executeMcpTool(ctx,"transition_workout_program_phase",{confirm:false});
  expect(result.structuredContent).toMatchObject({ok:false,code:"confirmation_required"});expect(rpc).not.toHaveBeenCalled();
 });
});

describe("personal mapped exercise plan identity",()=>{
 const custom="11111111-1111-4111-a111-111111111111";
 const name="Personal Lateral Raise";
 const exercise={exercise_source:"custom",exercise_id:custom,exercise_name:name,sets:3,reps:"10"};
 function owned(ctx:McpContext, allowed=true,workloadModel="resistance_sets"){
   const filters:Record<string,string>={};
   const queries:Record<string,string>[]=[];
   const from=vi.fn((table:string)=>{
     const q:Record<string,string>={table};
     return {select(){return this},eq(k:string,v:string){q[k]=v;filters[k]=v;return this},async maybeSingle(){queries.push(q);
       if(!allowed||q.user_id!==ctx.userId)return {data:null,error:null};
       return table==="user_custom_exercises"?{data:{id:custom,name,is_global:false,workload_model:workloadModel,category:"Custom exercise",equipment:"Dumbbells"},error:null}:{data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",custom_exercise_id:custom,user_custom_exercises:{workload_model:workloadModel,is_global:false},mapping_version:1,checksum:"d".repeat(64),user_custom_exercise_mapping_entries:[{muscle_id:"deltoid.lateral",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]},error:null};}}
   });
   Object.assign(ctx.supabase,{from});return queries;
 }
 it("saves the exact owned custom ID in legacy weekly plans without a global lookup",async()=>{
   const {ctx,rpc}=context();const queries=owned(ctx);
   const result=await executeMcpTool(ctx,"create_custom_workout_plan",plan(exercise));
   expect(result.structuredContent).toMatchObject({ok:true,mapped_exercises_count:1});
   expect(rpc).toHaveBeenCalledWith("create_workout_plan_atomic",expect.objectContaining({p_plan:expect.objectContaining({days:[expect.objectContaining({exercises:[expect.objectContaining({exercise_name:name,source_workout_id:custom})]})]})}));
   expect(queries).toEqual([expect.objectContaining({table:"user_custom_exercises",user_id:ctx.userId,id:custom}),expect.objectContaining({table:"user_custom_exercise_mapping_sets",user_id:ctx.userId,custom_exercise_id:custom,status:"published",schema_version:"exercise_muscle_mapping_v2"})]);
   expect(providers.v2.getActivityByIdentifier).not.toHaveBeenCalled();
 });
 it("preserves an existing owned personal ID in manual phase editing and rejects timed strength prescription",async()=>{
   const {ctx}=context();owned(ctx);
   const make=(ex:Record<string,unknown>)=>normalizeProgramPhases({start_date:"2026-12-28",phases:[{phase_number:1,name:"Return",duration_weeks:2,days:[{day_name:"Monday",day_number:1,weekday:"monday",exercises:[ex]}]}]}).phases;
   const {exercise_source:_,...existing}=exercise;
   const result=await resolveProgramPhaseExercises(ctx,make(existing),"en",true);
   expect(result.phases[0].days[0].exercises[0]).toMatchObject({source_workout_id:custom});
   expect(providers.v2.getActivityByIdentifier).not.toHaveBeenCalled();
   await expect(resolveProgramPhaseExercises(ctx,make({...exercise,duration_seconds:60}),"en")).rejects.toThrow("resistance strength");
 });
 it("preserves explicit timed personal activity duration while reporting zero resistance mappings",async()=>{
   const {ctx,rpc}=context();owned(ctx,true,"duration_exposure");
   rpc.mockImplementation(async (_name,args)=>{
     const p=args.p_plan as unknown as {phases:Array<Record<string,unknown>&{days:Array<Record<string,unknown>>}>};
     return {data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:[],scheduled_sessions_created:0,phases:p.phases.map(phase=>({...phase,days:phase.days.map(day=>({...day,phase_day_number:day.day_number}))}))},error:null};
   });
   const base={name:"Personal phases",start_date:"2026-12-28",activate:false,duration_weeks:2,idempotency_key:"synthetic-custom-timed",phases:[{phase_number:1,name:"Return",duration_weeks:2,days:[{day_number:1,day_name:"Monday",weekday:"monday",mobility:[{...exercise,sets:1,duration_seconds:45}]}]}]};
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",base)).structuredContent).toMatchObject({ok:true,mapped_exercises_count:0,unmapped_exercises_count:1,planned_sessions_count:2});
   expect(rpc).toHaveBeenCalledWith("create_workout_program_atomic",expect.objectContaining({p_plan:expect.objectContaining({phases:[expect.objectContaining({days:[expect.objectContaining({exercises:[expect.objectContaining({source_workout_id:custom,duration_seconds:45,reps:null,activity_kind:"mobility"})]})]})]})}));
   rpc.mockClear();
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",{...base,phases:[{...base.phases[0],days:[{...base.phases[0].days[0],mobility:[exercise]}]}]})).structuredContent).toMatchObject({ok:false});
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",plan(exercise))).structuredContent).toMatchObject({ok:false});
   expect(rpc).not.toHaveBeenCalled();
 });
 it("saves the same owned custom ID in a phased plan and rejects foreign IDs before writing",async()=>{
   const base={name:"Personal phases",start_date:"2026-12-28",activate:false,duration_weeks:2,idempotency_key:"synthetic-custom-phase",phases:[{phase_number:1,name:"Return",duration_weeks:2,days:[{day_number:1,day_name:"Monday",weekday:"monday",exercises:[exercise]}]}]};
   const {ctx,rpc}=context();owned(ctx);rpc.mockImplementation(async (_name,args)=>{
     const p=args.p_plan as unknown as {phases:Array<Record<string,unknown>&{days:Array<Record<string,unknown>>}>};
     return {data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:[],scheduled_sessions_created:0,phases:p.phases.map(phase=>({...phase,days:phase.days.map(day=>({...day,phase_day_number:day.day_number}))}))},error:null};
   });
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",base)).structuredContent).toMatchObject({ok:true,mapped_exercises_count:1,planned_sessions_count:2});
   expect(rpc).toHaveBeenCalledWith("create_workout_program_atomic",expect.objectContaining({p_plan:expect.objectContaining({phases:[expect.objectContaining({days:[expect.objectContaining({exercises:[expect.objectContaining({source_workout_id:custom})]})]})]})}));
   rpc.mockClear();owned(ctx,false);
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",base)).structuredContent).toMatchObject({ok:false});
   expect((await executeMcpTool(ctx,"create_custom_workout_plan",plan(exercise))).structuredContent).toMatchObject({ok:false});
   expect(rpc).not.toHaveBeenCalled();expect(providers.v2.getActivityByIdentifier).not.toHaveBeenCalled();
 });
});
