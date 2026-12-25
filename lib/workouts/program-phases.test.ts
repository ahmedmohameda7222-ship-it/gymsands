import { describe, expect, it } from "vitest";
import { normalizeProgramPhases, expandProgramPhases, programDaysForDate } from "./program-phases";
const day=(day_number:number,weekday:string)=>({day_number,day_name:weekday,exercises:[{exercise_name:"Barbell Bench Press",sets:2,reps:"10",rest_seconds:90}],weekday});
const input={start_date:"2026-12-28",duration_weeks:8,phases:[
  {phase_number:1,name:"Return",duration_weeks:2,min_session_duration_minutes:60,max_session_duration_minutes:75,target_rir:4,days:[day(1,"monday"),day(2,"tuesday"),day(3,"thursday")]},
  {phase_number:2,name:"Build",duration_weeks:6,requires_recovery_approval:true,min_session_duration_minutes:75,max_session_duration_minutes:90,days:[day(1,"Monday"),day(2,"Tuesday"),day(3,"Wednesday"),day(4,"Thursday")]}
]};
describe("phased workout schedule contract",()=>{
  it("normalizes the exact program, allows repeated weekdays across phases, and totals 30 potential sessions",()=>{
    const result=normalizeProgramPhases(input);
    expect(result.totalWeeks).toBe(8);expect(result.plannedSessions).toBe(30);
    expect(result.phases[0]).toMatchObject({start_week:1,start_date:"2026-12-28",target_rir:4,state:"approved"});
    expect(result.phases[1]).toMatchObject({start_week:3,start_date:"2027-01-11",state:"awaiting_recovery"});
    expect(expandProgramPhases(result.phases).map(x=>x.date)).toEqual(["2026-12-28","2026-12-29","2026-12-31","2027-01-04","2027-01-05","2027-01-07"]);
    const approved=result.phases.map(p=>({...p,state:"approved" as const}));
    const all=expandProgramPhases(approved);
    expect(all.length).toBe(30);expect(all[6]).toMatchObject({date:"2027-01-11",phase_number:2,week_index:3});
    expect(all.at(-1)?.date).toBe("2027-02-18");
  });
  it("rejects normalized duplicate weekdays, invalid dates, inconsistent duration, phase gaps and impossible durations",()=>{
    const bad=structuredClone(input);bad.phases[0].days[1].weekday=" Monday ";
    expect(()=>normalizeProgramPhases(bad)).toThrow(/unique/i);
    expect(()=>normalizeProgramPhases({...input,start_date:"2026-02-30"})).toThrow(/date/i);
    expect(()=>normalizeProgramPhases({...input,duration_weeks:9})).toThrow(/duration/i);
    expect(()=>normalizeProgramPhases({...input,phases:[input.phases[0],{...input.phases[1],phase_number:3}]})).toThrow(/order/i);
    expect(()=>normalizeProgramPhases({...input,phases:[{...input.phases[0],min_session_duration_minutes:90},input.phases[1]]})).toThrow(/duration/i);
  });
  it("does not schedule pending or later blocked phases, and keeps independent dates when recovery is postponed",()=>{
    const p=normalizeProgramPhases(input).phases;
    const later={...p[1],start_date:"2027-01-18",state:"approved" as const};
    const all=expandProgramPhases([p[0],later]);
    expect(all.length).toBe(30);expect(all[6].date).toBe("2027-01-18");expect(all[5].date).toBe("2027-01-07");
  });
});

it("returns only the approved phase days during its actual calendar range",()=>{
 const normalized=normalizeProgramPhases(input);
 const p=normalized.phases.map((phase,i)=>({...phase,id:`phase-${i}`}));
 const plan={id:"plan",name:"Fixture",user_id:"test",is_active:true,created_at:"",updated_at:"",program_start_date:input.start_date,program_phases:p,days:p.flatMap(phase=>phase.days.map(day=>({id:`${phase.id}-${day.day_number}`,plan_id:"plan",program_phase_id:phase.id,day_number:day.day_number,day_name:day.day_name,weekday:day.weekday,notes:null,exercises:[]})))};
 expect(programDaysForDate(plan,"2027-01-05").map(d=>d.program_phase_id)).toEqual(["phase-0","phase-0","phase-0"]);
 expect(programDaysForDate(plan,"2027-01-12")).toEqual([]);
 const approved={...plan,program_phases:p.map(phase=>({...phase,state:"approved" as const}))};
 expect(programDaysForDate(approved,"2027-01-12").map(d=>d.program_phase_id)).toEqual(["phase-1","phase-1","phase-1","phase-1"]);
 expect(programDaysForDate(approved,"2027-03-01")).toEqual([]);
});

it("uses the actual occurrence date rather than template weekday for a moved phased workout", async () => {
  const { scheduledProgramDayForDate } = await import("./program-phases");
  const phases = normalizeProgramPhases({...input,start_date:"2026-12-25"}).phases.map((p,i)=>({...p,id:"phase-"+i}));
  const plan={id:"plan",name:"Fixture",user_id:"test",is_active:true,created_at:"",updated_at:"",program_start_date:"2026-12-25",program_phases:phases,days:phases.flatMap(p=>p.days.map(d=>({id:p.id+"-"+d.day_number,plan_id:"plan",program_phase_id:p.id,day_number:d.day_number,day_name:d.day_name,weekday:d.weekday,notes:null,exercises:d.exercises})))} as unknown as import("@/types").UserWorkoutPlan;
  const rows=[{id:"s1",program_phase_id:"phase-0",plan_day_id:"phase-0-1",scheduled_date:"2026-12-25",status:"scheduled"}];
  expect(scheduledProgramDayForDate(plan,"2026-12-25",rows)?.id).toBe("phase-0-1");
  expect(scheduledProgramDayForDate(plan,"2026-12-28",rows)).toBeNull();
  expect(scheduledProgramDayForDate(plan,"2027-01-11",[{...rows[0],program_phase_id:"phase-1",plan_day_id:"phase-1-1",scheduled_date:"2027-01-11"}])).toBeNull();
  expect(scheduledProgramDayForDate({...plan,program_start_date:null},"2026-12-28")?.weekday).toBe("Monday");
});
