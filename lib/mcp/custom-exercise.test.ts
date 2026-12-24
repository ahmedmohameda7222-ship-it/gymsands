import {describe,it,expect,vi} from "vitest";
import {mcpTools} from "./tools";
import {executeMcpTool} from "./public-surface";
import type {McpContext} from "./auth";
import {validateMcpToolInput} from "./safety";
import {calculateAdvancedExposure,getAdvancedExercisePreview,type AdvancedMuscleMappingEntry,type AdvancedMuscleMappingReference} from "@/lib/train/muscle-intelligence/advanced-exposure";
const id="11111111-1111-4111-8111-111111111111";
const owner="22222222-2222-4222-8222-222222222222";
const input={name:"Seated Lateral Raise",equipment:"Dumbbells",instructions:"Raise arms with control.",confirm:true,idempotency_key:"custom-exercise-test",muscle_mapping:[{muscle_target:"deltoid.lateral",role:"primary",contribution:1,side_scope:"bilateral"}]};
describe("custom exercise creation",()=>{
 it("exposes dedicated custom exercise, validates atlas and requires consent before any RPC",async()=>{
  expect(mcpTools.find(x=>x.name==="create_custom_exercise")).toBeTruthy();
  const rpc=vi.fn();const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  expect((await executeMcpTool(ctx,"create_custom_exercise",{...input,confirm:false})).isError).toBe(true);
  expect((await executeMcpTool(ctx,"create_custom_exercise",{...input,muscle_mapping:[{...input.muscle_mapping[0],muscle_target:"invented"}]})).isError).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
 });
 it("saves owner-scoped stable ID and mapping in one RPC and labels as custom",async()=>{
  const rpc=vi.fn(async(_name:string,args:Record<string,unknown>)=>({data:{exercise_id:args.p_id,mapping_set_id:id,exercise_name:input.name,workload_model:args.p_workload_model},error:null}));
  const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  const result=await executeMcpTool(ctx,"create_custom_exercise",input);
  expect(result.structuredContent).toMatchObject({ok:true,exercise_id:expect.any(String),exercise_source:"custom",heatmap_mapped:true,mapping_authority:"user_confirmed_estimate"});
  const replay=await executeMcpTool(ctx,"create_custom_exercise",input);
  expect(replay.structuredContent).toEqual(result.structuredContent);
  expect(rpc.mock.calls[0][1].p_id).toEqual(rpc.mock.calls[1][1].p_id);
  expect(rpc).toHaveBeenCalledWith("create_mcp_custom_exercise_with_workload_atomic",expect.objectContaining({p_user_id:owner,p_name:input.name}));
 });
});

it("searches only the caller's personal exercises and returns their mapped identity",async()=>{
 const search=vi.fn();const rows=[{id,name:input.name,equipment:input.equipment,target_muscle:"deltoid.lateral",workload_model:"resistance_sets"}];const eq=vi.fn((_key:string,_value:unknown)=>query);
 const query={select(){return this},eq,ilike:search.mockImplementation(()=>query),order(){return this},limit:async()=>({data:rows,error:null}),maybeSingle:async()=>({data:{id,custom_exercise_id:id,user_custom_exercises:{workload_model:"resistance_sets",is_global:false},mapping_version:1,checksum:"d".repeat(64),user_custom_exercise_mapping_entries:[{muscle_id:"deltoid.lateral",role:"primary",contribution:1,side_scope:"bilateral",sort_order:1}]},error:null})};
 const ctx={supabase:{from:()=>query},userId:owner} as unknown as McpContext;
 expect(mcpTools.find(x=>x.name==="search_custom_exercises")).toBeTruthy();
 const result=await executeMcpTool(ctx,"search_custom_exercises",{query:"Lateral Raise",limit:5});
 expect(result.structuredContent).toEqual({ok:true,has_more:false,exercises:[{exercise_id:id,exercise_name:input.name,exercise_source:"custom",equipment:input.equipment,target_muscle:"deltoid.lateral",workload_model:"resistance_sets",heatmap_mapped:true,anatomy_mapped:true,estimated_muscle_mapping:input.muscle_mapping,mapping_authority:"personal_estimate"}]});
 expect(eq).toHaveBeenCalledWith("user_id",owner);expect(eq).toHaveBeenCalledWith("is_global",false);
});
it("creates timed anatomy without claiming resistance heatmap coverage",async()=>{
 const rpc=vi.fn(async(_name:string,args:Record<string,unknown>)=>({data:{exercise_id:args.p_id,mapping_set_id:id,exercise_name:input.name,workload_model:args.p_workload_model},error:null}));
 const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
 const result=await executeMcpTool(ctx,"create_custom_exercise",{...input,workload_model:"duration_exposure"});
 expect(result.structuredContent).toMatchObject({ok:true,workload_model:"duration_exposure",anatomy_mapped:true,heatmap_mapped:false});
 expect(rpc).toHaveBeenCalledWith("create_mcp_custom_exercise_with_workload_atomic",expect.objectContaining({p_workload_model:"duration_exposure"}));
});

describe("personal anatomy role/contribution contract",()=>{
 it("advertises role-dependent contributions and rejects invalid combinations at the public schema boundary",()=>{
  const tool=mcpTools.find(x=>x.name==="create_custom_exercise")!;
  const roles=["primary","secondary","stabilizer"] as const;
  const values=[0,0.25,0.5,0.75,1,0.3];
  const expected={primary:[0.75,1],secondary:[0.25,0.5],stabilizer:[0]};
  for(const role of roles)for(const contribution of values){
   const candidate={...input,muscle_mapping:[...input.muscle_mapping,{muscle_target:"trapezius.upper",role,contribution,side_scope:"bilateral"}]};
   const validated=validateMcpToolInput(tool,candidate);
   expect(validated.success,`${role} ${contribution}`).toBe(expected[role].includes(contribution));
   if(!validated.success && role==="stabilizer" && contribution===0.25)
    expect(validated.errors.join(" ")).toMatch(/stabilizer[^.]*0/i);
  }
  expect(tool.description).toMatch(/stabilizer[^.]*0/i);
 });

 it.each(["bilateral","left","right"])("keeps a valid zero-load stabilizer with %s side scope in the saved mapping and preview",async(side_scope)=>{
  const muscle_mapping=[...input.muscle_mapping,{muscle_target:"trapezius.upper",role:"stabilizer",contribution:0,side_scope}];
  const rpc=vi.fn(async(_name:string,args:Record<string,unknown>)=>({data:{exercise_id:args.p_id,mapping_set_id:id,exercise_name:input.name,workload_model:args.p_workload_model},error:null}));
  const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  const result=await executeMcpTool(ctx,"create_custom_exercise",{...input,muscle_mapping});
  expect(result.structuredContent).toMatchObject({ok:true,estimated_muscle_mapping:expect.arrayContaining([muscle_mapping[1]])});
  const entries=rpc.mock.calls[0][1].p_entries as AdvancedMuscleMappingEntry[];
  const mapping:AdvancedMuscleMappingReference={targetId:id,targetType:"custom_exercise",mappingSetId:id,mappingVersion:1,schemaVersion:"exercise_muscle_mapping_v2",checksum:"a".repeat(64),entries};
  expect(getAdvancedExercisePreview(mapping).targets.find(x=>x.targetId==="trapezius.upper")).toMatchObject({previewRole:"stabilizer",heatLevel:"light"});
  expect(calculateAdvancedExposure({scope:"single_session",items:[{itemId:id,mapping,qualifyingSets:3}]}).targets.find(x=>x.targetId==="trapezius.upper")).toMatchObject({rawExposure:0,heatLevel:"none"});
 });

 it("explains an invalid stabilizer contribution without changing it or calling the database",async()=>{
  const rpc=vi.fn();const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  const result=await executeMcpTool(ctx,"create_custom_exercise",{...input,muscle_mapping:[...input.muscle_mapping,{muscle_target:"trapezius.upper",role:"stabilizer",contribution:0.25,side_scope:"bilateral"}]});
  expect(result.structuredContent).toMatchObject({ok:false,code:"invalid_muscle_mapping",message:expect.stringMatching(/stabilizer[^.]*0/i)});
  expect(rpc).not.toHaveBeenCalled();
 });

 it.each([
  {muscle_target:"invented",role:"stabilizer",contribution:0,side_scope:"bilateral"},
  {muscle_target:"trapezius.upper",role:"stabilizer",contribution:0,side_scope:"both"},
  {muscle_target:"deltoid.lateral",role:"stabilizer",contribution:0,side_scope:"left"}
 ])("does not bypass atlas, side, or uniqueness constraints: %j",async(entry)=>{
  const rpc=vi.fn();const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  const result=await executeMcpTool(ctx,"create_custom_exercise",{...input,muscle_mapping:[...input.muscle_mapping,entry]});
  expect(result.isError).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
 });
 it("still requires a primary target",async()=>{
  const rpc=vi.fn();const ctx={supabase:{rpc},userId:owner} as unknown as McpContext;
  expect((await executeMcpTool(ctx,"create_custom_exercise",{...input,muscle_mapping:[{muscle_target:"trapezius.upper",role:"stabilizer",contribution:0,side_scope:"bilateral"}]})).isError).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
 });
});
