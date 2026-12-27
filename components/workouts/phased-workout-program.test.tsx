// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect,it,vi } from "vitest";
import { PhasedWorkoutProgramEditor,PhasedWorkoutProgramDetail } from "./phased-workout-program";
import { addDays, todayIso } from "@/lib/date-utils";
import type { UserWorkoutPlan } from "@/types";
const fixture=vi.hoisted(()=>({mutate:vi.fn(),search:vi.fn(),rows:[] as unknown[]}));
vi.mock("@/lib/i18n/train",()=>({useTrainTranslation:()=>({
 language:"en",dir:"ltr",locale:"en-US",
 tr:(key:string)=>({startDay:"Start day",editDay:"Edit day",resumeWorkout:"Resume workout"}[key]??key)
})}));
vi.mock("@/services/workouts/program-phases/client",()=>({mutateWorkoutProgram:fixture.mutate}));
vi.mock("@/services/activity-catalog/client",()=>({searchLibraryDomainActivities:fixture.search}));
vi.mock("@/services/database/workout-plan-loader",()=>({getWorkoutPlanById:vi.fn()}));
vi.mock("@/lib/supabase/client",()=>({supabase:{from:()=>{const q={select:()=>q,eq:()=>q,then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(resolve({data:fixture.rows,error:null}))};return q;}}}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
const activity={id:"33333333-3333-4333-8333-333333333333",name:"Synthetic movement"};
const phase={id:"phase-a",phase_number:1,name:"Return",duration_weeks:2,start_week:1,start_date:"2026-12-28",min_session_duration_minutes:60,max_session_duration_minutes:75,target_rir:4,requires_recovery_approval:false,state:"approved" as const};
const day={id:"day-a",plan_id:"plan",day_number:1,phase_day_number:1,program_phase_id:"phase-a",day_name:"Upper A",weekday:"Monday" as const,notes:null,exercises:[{id:"exercise-a",plan_day_id:"day-a",source_workout_id:activity.id,workout_id:null,exercise_name:activity.name,category:"strength",target_muscle:"Chest",equipment:"Barbell",sets:3,reps:"10",rest_seconds:75,sort_order:1,notes:null,activity_kind:"strength",target_rir:4}]};
const plan:UserWorkoutPlan={id:"plan",user_id:"user",name:"Synthetic",is_active:true,created_at:"",updated_at:"2026-12-24T00:00:00Z",program_start_date:"2026-12-28",program_phases:[phase,{...phase,id:"phase-b",name:"Build",phase_number:2,start_week:3,duration_weeks:6,start_date:"2027-01-11",state:"awaiting_recovery",requires_recovery_approval:true}],days:[day,{...day,id:"day-b",program_phase_id:"phase-b",day_name:"Lower B"}]};
function buttons(host:HTMLElement,label:string){return [...host.querySelectorAll("button")].filter(button=>button.textContent?.trim()===label);}
async function click(button:HTMLElement){await act(async()=>button.click());}
it("renders independent phase controls and actual held-phase status without fabricating sessions",async()=>{
 fixture.rows=[{id:"session",program_phase_id:"phase-a",plan_day_id:"day-a",scheduled_date:"2026-12-28",status:"completed"}];
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<PhasedWorkoutProgramDetail plan={plan} onUpdated={vi.fn()}/>));
  expect(host.textContent).toContain("Upper A");expect(host.textContent).toContain("Lower B");expect(host.textContent).toContain("Awaiting recovery");
  expect(host.textContent).toContain("Completed: 1");expect(host.textContent).toContain("Completed: 0");
  expect(host.textContent).toContain("RIR 4");
  await click(buttons(host,"Approve progression / Postpone")[0]);
  expect(buttons(host,"Approve progression")[0].disabled).toBe(true);
  expect(fixture.mutate).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();}
});
it("adds separately editable phases and preserves the conditional recovery checkbox",async()=>{
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<PhasedWorkoutProgramEditor onSaved={vi.fn()}/>));
  await click(buttons(host,"Add phase")[0]);
  expect([...host.querySelectorAll("h2")].map(h=>h.textContent)).toEqual(["Phase 1","Phase 2"]);
  const recovery=[...host.querySelectorAll("input[type=checkbox]")].find(input=>input.parentElement?.textContent?.includes("Require recovery approval")) as HTMLInputElement;
  expect(recovery.checked).toBe(true);
  await click(buttons(host,"Add day")[1]);
  expect([...host.querySelectorAll("h3")].map(h=>h.textContent)).toEqual(["Training day 1","Training day 1","Training day 2"]);
  await click(buttons(host,"Save program")[0]);
  expect(host.querySelector("[role=alert]")).toBeTruthy();
  expect(fixture.mutate).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();}
});
it("opens a phase day with its exact next occurrence and a direct edit link",async()=>{
 const today=todayIso();
 fixture.rows=[
  {id:"next",program_phase_id:"phase-a",plan_day_id:"day-a",scheduled_date:addDays(today,2),status:"scheduled"},
  {id:"later",program_phase_id:"phase-a",plan_day_id:"day-a",scheduled_date:addDays(today,9),status:"scheduled"},
  {id:"held",program_phase_id:"phase-b",plan_day_id:"day-b",scheduled_date:today,status:"scheduled"}
 ];
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<PhasedWorkoutProgramDetail plan={{...plan,program_phases:[{...phase,start_date:today},{...plan.program_phases![1],start_date:today}]}} onUpdated={vi.fn()}/>));
  const [day,heldDay]=host.querySelectorAll("details");
  await click(day.querySelector("summary")!);
  expect(day.open).toBe(true);
  expect(day.querySelector('a[href="/workouts/session/day/day-a?scheduledSession=next"]')?.textContent).toBe("Start day");
  expect([...day.querySelectorAll("a")].map(link => [link.textContent, link.getAttribute("href")])).toContainEqual(["Edit day","/my-workout/plans/plan/edit?phase=phase-a&day=day-a"]);
  expect(heldDay.querySelector('a[href^="/workouts/session/"]')).toBeNull();
 }finally{await act(async()=>root.unmount());host.remove();}
});
it("submits a complete phase edit with the current version and verified activity identity",async()=>{
 fixture.mutate.mockClear();fixture.mutate.mockResolvedValue({id:plan.id});
 const onSaved=vi.fn();const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<PhasedWorkoutProgramEditor plan={plan} phase={phase} onSaved={onSaved}/>));
  await click(buttons(host,"Save program")[0]);
  expect(fixture.mutate).toHaveBeenCalledWith(expect.objectContaining({operation:"edit",plan_id:plan.id,phase_id:phase.id,expected_updated_at:plan.updated_at,phase:expect.objectContaining({name:"Return",duration_weeks:2,days:[expect.objectContaining({weekday:"Monday",exercises:[expect.objectContaining({exercise_id:activity.id,exercise_name:activity.name,target_rir:4})]})]})}));
  expect(onSaved).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>root.unmount());host.remove();}
});
async function fill(input:HTMLInputElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));});}
function findLabeledInput(root:ParentNode,text:string){return [...root.querySelectorAll("label")].find(label=>label.childNodes[0]?.textContent?.trim()===text)?.querySelector("input") as HTMLInputElement;}
it("creates a two-phase 30-session draft through the actual editor without an implicit activation",async()=>{
 fixture.mutate.mockClear();fixture.mutate.mockResolvedValue({id:plan.id});fixture.search.mockResolvedValue({data:[activity]});
 const host=document.createElement("div");document.body.appendChild(host);const root=createRoot(host);const onSaved=vi.fn();
 try{
  await act(async()=>root.render(<PhasedWorkoutProgramEditor onSaved={onSaved}/>));
  await fill(findLabeledInput(host,"Program name"),"Synthetic eight week draft");
  await fill(findLabeledInput(host,"Start date"),"2026-12-28");
  await click(buttons(host,"Add phase")[0]);
  const cards=[...host.querySelectorAll("h2")].map(h=>h.parentElement!.parentElement!);
  await fill(findLabeledInput(cards[0],"Phase name"),"Return");
  await fill(findLabeledInput(cards[1],"Phase name"),"Build");
  await fill(findLabeledInput(cards[1],"Weeks"),"6");
  await fill(findLabeledInput(cards[1],"Min. minutes"),"75");
  await fill(findLabeledInput(cards[1],"Max. minutes"),"90");
  await click(buttons(cards[0],"Add day")[0]);await click(buttons(cards[0],"Add day")[0]);
  await click(buttons(cards[1],"Add day")[0]);await click(buttons(cards[1],"Add day")[0]);await click(buttons(cards[1],"Add day")[0]);
  const weekdays=[["Monday","Tuesday","Thursday"],["Monday","Tuesday","Wednesday","Thursday"]];
  for(let pi=0;pi<2;pi++){
   const days=[...cards[pi].querySelectorAll("section")];
   for(let di=0;di<days.length;di++){
    const section=days[di] as HTMLElement;
    await fill(findLabeledInput(section,"Training day name"),`Day ${di+1}`);
    const select=section.querySelector("select")!;
    await act(async()=>{select.value=weekdays[pi][di];select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click(buttons(section,"Find activity")[0]);
    const search=section.querySelector("input[aria-label='Search library']") as HTMLInputElement;
    await fill(search,"Synthetic");
    await click(buttons(section,"Search library")[0]);
    await click(buttons(section,"Synthetic movement")[0]);
   }
  }
  expect(host.textContent).toContain("Planned sessions: 30");
  await click(buttons(host,"Save program")[0]);
  expect(fixture.mutate).toHaveBeenCalledWith(expect.objectContaining({operation:"create",activate:false,start_date:"2026-12-28",idempotency_key:expect.any(String),phases:[expect.objectContaining({duration_weeks:2,requires_recovery_approval:false,days:expect.arrayContaining([expect.objectContaining({weekday:"Thursday"})])}),expect.objectContaining({duration_weeks:6,requires_recovery_approval:true,days:expect.arrayContaining([expect.objectContaining({weekday:"Wednesday"})])})]}));
  expect(onSaved).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>root.unmount());host.remove();}
});
