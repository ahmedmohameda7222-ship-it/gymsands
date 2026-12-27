import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpContext } from "./auth";
import { executeMcpTool } from "./public-surface";
import { mcpTools } from "./tools";
import { validateMcpToolInput, sanitizeMcpToolResult, validateMcpToolOutput } from "./safety";
import { calculatePlanAdvancedMuscleExposure } from "../train/muscle-intelligence/plan-advanced-analysis";
import { REVIEWED_ADVANCED_EXERCISE_MAPPINGS, REVIEWED_ADVANCED_VERIFIED_PROVIDER_IDENTITIES } from "../train/muscle-intelligence/advanced-mapping-registry";
import type { TrainingActivity } from "@/lib/activity-catalog/types";
import { CatalogError } from "@/lib/activity-catalog/errors";

vi.mock("@/lib/integrations/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integrations/env")>();
  return { ...actual, serverEnv: { ...actual.serverEnv, plaivraActivityCatalogMode: "legacy" } };
});

const provider = vi.hoisted(() => ({ searchActivities: vi.fn(), getActivity: vi.fn() }));
vi.mock("@/services/activity-catalog/server/selector", () => ({createActivityCatalogProvider: () => provider}));
const bench = REVIEWED_ADVANCED_EXERCISE_MAPPINGS.find(x=>x.slug==="barbell-bench-press")!;
const squat = REVIEWED_ADVANCED_EXERCISE_MAPPINGS.find(x=>x.slug==="barbell-back-squat")!;
const providerBench = REVIEWED_ADVANCED_VERIFIED_PROVIDER_IDENTITIES.find(x=>x.slug==="barbell-bench-press")!;
function activity(id:string,name:string,target:string,equipment="Barbell"):TrainingActivity {return {id,name,slug:name.toLowerCase().replaceAll(" ","_"),instructions:[{order:1,text:"Catalog instruction"}],difficulty:"beginner",movementPattern:null,version:1,activityType:{id:"strength",name:"Strength",slug:"strength"},equipment:[{id:equipment,slug:equipment.toLowerCase(),name:equipment,isRequired:true}],muscles:[{id:target,name:target,slug:target.toLowerCase(),role:"primary"}],sports:[],sessionTypes:[],sessionPhases:[],trainingGoals:[],translations:{},updatedAt:null};}
const benchActivity=activity(bench.reference.targetId,"Barbell Bench Press","Chest"); const squatActivity=activity(squat.reference.targetId,"Barbell Back Squat","Quadriceps");
const flat=[benchActivity,squatActivity];
const meta={source:"legacy",degraded:false,catalogVersion:"legacy"};
function result(items:TrainingActivity[],degraded=false){return {data:{activities:items,pagination:{limit:50,offset:0,returned:items.length,nextOffset:null}},meta:{...meta,degraded}};}
function context(){const rpc=vi.fn(async (_name:string,args:{p_plan:{days:unknown[]}})=>({data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:args.p_plan.days},error:null})); const ctx={supabase:{rpc},userId:"22222222-2222-4222-8222-222222222222",connectionId:"33333333-3333-4333-8333-333333333333",scopes:["plaivra.full_access"],profile:{id:"22222222-2222-4222-8222-222222222222",role:"member"}} as unknown as McpContext;return {ctx,rpc};}
function plan(exercises:Record<string,unknown>[], activate=true){return {name:"Synthetic plan",start_date:"2026-12-24",activate,duration_weeks:4,days_per_week:1,days:[{day_name:"Day 1",day_number:1,weekday:"Monday",focus:"Strength",exercises}],idempotency_key:"audit-test-20261224-0001"};}
const planTool=mcpTools.find(x=>x.name==="create_custom_workout_plan")!;
const exercises=[{exercise_name:"Barbell Bench Press",target_muscle:"wrong",equipment:"wrong",sets:3,reps:"8",rest_seconds:90},{exercise_name:"Barbell Back Squat",sets:4,reps:"10"}];
beforeEach(()=>{vi.clearAllMocks();provider.searchActivities.mockImplementation(async ({query})=>result(flat.filter(x=>x.name.toLowerCase().includes(query.toLowerCase()))));provider.getActivity.mockImplementation(async id=>{const found=flat.find(x=>x.id===id);if(!found)throw new CatalogError("catalog_not_found");return {data:found,meta};});});
describe("Workout plan uses authoritative Exercise Library identities",()=>{
 it("saves both canonical IDs, catalog metadata, prescription and schedule, and calculates 2/2 coverage",async()=>{const {ctx,rpc}=context();const input=plan(exercises);const checked=validateMcpToolInput(planTool,input);expect(checked.success).toBe(true);const saved=await executeMcpTool(ctx,planTool.name,input);expect(saved.isError).not.toBe(true);const args=(rpc.mock.calls[0] as unknown as [string,{p_plan:{days:Array<{focus:string;weekday:string;exercises:Array<{source_workout_id:string;sets:number;exercise_name:string}>}>}}])[1];expect(args.p_plan.days[0]).toMatchObject({focus:"Strength",weekday:"Monday",exercises:[{source_workout_id:benchActivity.id,exercise_name:benchActivity.name,target_muscle:"Chest",equipment:"Barbell",sets:3,reps:"8",rest_seconds:90,instructions:"Catalog instruction"},{source_workout_id:squatActivity.id,sets:4,reps:"10"}]});const exposure=calculatePlanAdvancedMuscleExposure({scope:"entire_plan",days:args.p_plan.days});expect(exposure.coverage).toEqual({totalItemCount:2,includedItemCount:2,unmappedItemCount:0});expect(saved.structuredContent).toMatchObject({mapped_exercises_count:2,unmapped_exercises_count:0});});
 it("accepts and preserves a verified provider exercise ID with the same name",async()=>{const {ctx,rpc}=context();const external={...benchActivity,id:providerBench.providerActivityId};provider.getActivity.mockResolvedValue({data:external,meta:{...meta,source:"external"}});const input=plan([{exercise_name:external.name,exercise_id:external.id,sets:3}]);expect(validateMcpToolInput(planTool,input).success).toBe(true);const saved=await executeMcpTool(ctx,planTool.name,input);expect(saved.isError).not.toBe(true);expect(rpc).toHaveBeenCalledWith("create_workout_plan_atomic",expect.objectContaining({p_plan:expect.objectContaining({days:[expect.objectContaining({exercises:[expect.objectContaining({source_workout_id:external.id})]})]})}));});
 it("does not write any plan when a name is ambiguous",async()=>{const {ctx,rpc}=context();provider.searchActivities.mockResolvedValue(result([benchActivity,activity("44444444-4444-4444-8444-444444444444",benchActivity.name,"Chest","Dumbbell")]));const saved=await executeMcpTool(ctx,planTool.name,plan([{exercise_name:benchActivity.name,sets:3}]));expect(saved.isError).toBe(true);expect(saved.structuredContent.code).toBe("exercise_ambiguous");expect(rpc).not.toHaveBeenCalled();});
 it("does not write partial plans when an exercise is missing",async()=>{const {ctx,rpc}=context();const saved=await executeMcpTool(ctx,planTool.name,plan([...exercises,{exercise_name:"Made up movement",sets:2}]));expect(saved.isError).toBe(true);expect(saved.structuredContent.code).toBe("exercise_not_found");expect(rpc).not.toHaveBeenCalled();});
 it("rejects an explicit ID whose name contradicts the catalog",async()=>{const {ctx,rpc}=context();const saved=await executeMcpTool(ctx,planTool.name,plan([{exercise_name:squatActivity.name,exercise_id:benchActivity.id,sets:3}]));expect(saved.isError).toBe(true);expect(saved.structuredContent.code).toBe("exercise_identity_mismatch");expect(rpc).not.toHaveBeenCalled();});
 it("fails closed when the provider supplies degraded demo/fallback data",async()=>{const {ctx,rpc}=context();provider.searchActivities.mockResolvedValue(result([benchActivity],true));const saved=await executeMcpTool(ctx,planTool.name,plan([exercises[0]]));expect(saved.structuredContent.code).toBe("exercise_catalog_unavailable");expect(rpc).not.toHaveBeenCalled();});
 it("does not silently invent weekdays for an active workout plan",async()=>{const {ctx,rpc}=context();const input=plan(exercises);delete (input.days[0] as Partial<typeof input.days[0]>).weekday;const saved=await executeMcpTool(ctx,planTool.name,input);expect(saved.structuredContent.code).toBe("invalid_workout_plan");expect(rpc).not.toHaveBeenCalled();});
 it("does not claim linkage success when the database returns a mismatched persisted identity",async()=>{const {ctx,rpc}=context();rpc.mockResolvedValueOnce({data:{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",days:[{exercises:[{source_workout_id:null}]}]},error:null});const saved=await executeMcpTool(ctx,planTool.name,plan(exercises));expect(saved.isError).toBe(true);expect(saved.structuredContent.code).toBe("workout_plan_readback_mismatch");expect(rpc).toHaveBeenCalledTimes(1);});
 it("rejects fractional sets and a server-relative date before writing",async()=>{const {ctx,rpc}=context();const invalid=plan([{exercise_name:benchActivity.name,sets:2.5}]);expect((await executeMcpTool(ctx,planTool.name,invalid)).structuredContent.code).toBe("invalid_workout_plan");const implicit={...plan(exercises),start_date:"today"};expect((await executeMcpTool(ctx,planTool.name,implicit)).structuredContent.code).toBe("invalid_workout_plan");expect(rpc).not.toHaveBeenCalled();});
 it("preserves a real but unmapped catalog exercise and reports partial coverage honestly",async()=>{const {ctx}=context();const third=activity("55555555-5555-4555-8555-555555555555","Verified Custom Variant","Chest");provider.getActivity.mockResolvedValue({data:third,meta});const saved=await executeMcpTool(ctx,planTool.name,plan([{exercise_name:third.name,exercise_id:third.id,sets:3}]));expect(saved.isError).not.toBe(true);expect(saved.structuredContent).toMatchObject({mapped_exercises_count:0,unmapped_exercises_count:1});expect(saved.structuredContent.next_step_hint).toContain("do not claim complete");});
 it("requires a stable exercise identity for performed set logging and completion",()=>{const session="66666666-6666-4666-8666-666666666666";const key="audit-test-20261224-0002";const log=mcpTools.find(x=>x.name==="log_exercise_sets")!;const complete=mcpTools.find(x=>x.name==="complete_workout")!;expect(validateMcpToolInput(log,{workout_session_id:session,exercise_name:benchActivity.name,sets:[{set_number:1,reps:8}],idempotency_key:key}).success).toBe(false);expect(validateMcpToolInput(complete,{workout_session_id:session,logs:[{exercise_name:benchActivity.name,set_number:1,reps:8}],idempotency_key:key}).success).toBe(false);expect(validateMcpToolInput(log,{workout_session_id:session,exercise_name:benchActivity.name,exercise_order:1,sets:[{set_number:1,reps:8}],idempotency_key:key}).success).toBe(true);});
 it("returns only catalog identity and factual coverage through the search tool",async()=>{const {ctx,rpc}=context();const tool=mcpTools.find(x=>x.name==="search_exercises");expect(tool).toBeDefined();const found=await executeMcpTool(ctx,"search_exercises",{query:"Bench Press"});expect(found.structuredContent).toMatchObject({ok:true,exercises:[{exercise_id:benchActivity.id,exercise_name:benchActivity.name,heatmap_mapped:true}]});expect(validateMcpToolOutput(tool!,sanitizeMcpToolResult(found,tool!.outputSchema)).success).toBe(true);expect(rpc).not.toHaveBeenCalled();});
});

describe("MCP weekday boundary", () => {
  function fourDays(activate:boolean, weekdays = ["monday","tuesday","wednesday","thursday"]) {
    return {...plan(exercises,activate),start_date:"2026-12-28",duration_weeks:8,days_per_week:4,
      days:weekdays.map((weekday,index)=>({day_number:index+1,day_name:"Day "+(index+1),weekday,exercises:[exercises[0]]}))};
  }
  it.each([false,true])("normalizes the exact four-day request and preserves activate=%s",async activate=>{
    const {ctx,rpc}=context();const input=fourDays(activate);
    const validation=validateMcpToolInput(planTool,input);
    expect(validation.success).toBe(true);
    if(!validation.success)throw Error("unexpected invalid input");
    expect(validation.value.activate).toBe(activate);
    const result=await executeMcpTool(ctx,planTool.name,validation.value);
    expect(result.structuredContent).toMatchObject({ok:true,saved_days_count:4});
    expect(rpc).toHaveBeenCalledWith("create_workout_plan_atomic",expect.objectContaining({p_activate:activate,p_schedule_start_date:"2026-12-28",p_plan:expect.objectContaining({days:[
      expect.objectContaining({weekday:"Monday"}),expect.objectContaining({weekday:"Tuesday"}),expect.objectContaining({weekday:"Wednesday"}),expect.objectContaining({weekday:"Thursday"})
    ]})}));
  });
  it.each([false,true])("rejects normalized duplicate and invalid supplied weekdays before any write (activate=%s)",async activate=>{
    const {ctx,rpc}=context();
    for(const weekdays of [["Monday"," monday ","Wednesday","Thursday"],["Monday","Not a weekday","Wednesday","Thursday"],["Monday"," ","Wednesday","Thursday"]]){
      const result=await executeMcpTool(ctx,planTool.name,fourDays(activate,weekdays));
      expect(result.structuredContent).toMatchObject({ok:false,code:"invalid_workout_plan"});
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("allows an inactive draft to omit days but never invents them",async()=>{
    const{ctx,rpc}=context();const input=plan(exercises,false);
    delete (input.days[0] as Partial<typeof input.days[0]>).weekday;
    const r=await executeMcpTool(ctx,planTool.name,input);
    expect(r.structuredContent.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("create_workout_plan_atomic",expect.objectContaining({p_activate:false,p_plan:expect.objectContaining({days:[expect.objectContaining({weekday:null})]})}));
  });
});
