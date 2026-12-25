// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe,it,expect,vi } from "vitest";
import { ExerciseMusclePreview } from "./exercise-muscle-preview";
const api=vi.hoisted(()=>({getLibraryPlanMappings:vi.fn()}));
vi.mock("@/services/activity-catalog/client",()=>api);
vi.mock("@/components/train/muscle-heat-map/muscle-heat-map",()=>({MuscleHeatMap:({state,analysis,disclosure}:{state:string;analysis?:{scope?:string};disclosure?:string})=><div data-state={state} data-scope={analysis?.scope}>{disclosure}</div>}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
describe("personal anatomy preview",()=>{
 it("requests owner anatomical preview and labels it as estimated, not resistance load",async()=>{
 const id="11111111-1111-4111-a111-111111111111";
 api.getLibraryPlanMappings.mockResolvedValue({mappings:{[id]:{targetId:id,targetType:"custom_exercise",mappingSetId:"mapping",mappingVersion:1,schemaVersion:"exercise_muscle_mapping_v2",checksum:"a".repeat(64),entries:[{muscleId:"deltoid.lateral",role:"primary",contribution:1,sideScope:"bilateral",sortOrder:1}]}}});
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try {
 await act(async()=>root.render(<ExerciseMusclePreview exercise={{id,is_global:false,name:"Personal timed shoulder movement"}} language="en"/>));
 expect(api.getLibraryPlanMappings).toHaveBeenCalledWith([id],expect.objectContaining({signal:expect.any(AbortSignal)}),true);
 expect(host.querySelector('[data-state="ready"][data-scope="exercise_preview"]')).toBeTruthy();
 expect(host.textContent).toContain("Personal anatomical estimate, not a measurement of training load.");
 } finally {await act(async()=>root.unmount());host.remove();}
 });
});

it("recovers an unavailable personal anatomy preview using Retry",async()=>{
 const id="11111111-1111-4111-a111-111111111111";
 api.getLibraryPlanMappings.mockReset();api.getLibraryPlanMappings.mockRejectedValueOnce(new Error("temporary failure")).mockResolvedValueOnce({mappings:{[id]:{targetId:id,targetType:"custom_exercise",mappingSetId:"mapping",mappingVersion:1,schemaVersion:"exercise_muscle_mapping_v2",checksum:"a".repeat(64),entries:[{muscleId:"deltoid.lateral",role:"primary",contribution:1,sideScope:"bilateral",sortOrder:1}]}}});
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try{await act(async()=>root.render(<ExerciseMusclePreview exercise={{id,is_global:false,name:"Fixture"}} language="en"/>));expect(host.querySelector('[data-state="unavailable"]')).toBeTruthy();const retry=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Retry muscle analysis');expect(retry).toBeTruthy();await act(async()=>retry!.click());expect(host.querySelector('[data-state="ready"]')).toBeTruthy();}finally{await act(async()=>root.unmount());host.remove();}
});
