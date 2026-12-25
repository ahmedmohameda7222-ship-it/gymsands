import type { Weekday, UserWorkoutPlan } from "@/types";
import { WORKOUT_WEEKDAYS, normalizeWorkoutWeekday } from "./weekday";

type ObjectValue = Record<string, unknown>;
export type ProgramPhaseState = "approved" | "awaiting_recovery";
export type ProgramBlock = "warmup" | "mobility" | "exercises" | "cardio" | "cooldown" | "stretching";
export const PROGRAM_BLOCKS: readonly ProgramBlock[] = ["warmup", "mobility", "exercises", "cardio", "cooldown", "stretching"];
export type ProgramExerciseInput = ObjectValue & {exercise_name: string; sets?: number; reps?: string; rest_seconds?: number; target_rir?: number; duration_seconds?:number; exercise_id?:string};
export type ProgramDayInput = ObjectValue & {day_number:number;day_name:string;weekday:Weekday;session_duration_minutes?:number} & Partial<Record<ProgramBlock,ProgramExerciseInput[]>>;
export type NormalizedProgramPhase = {
  phase_number:number; name:string; duration_weeks:number; start_week:number; start_date:string;
  min_session_duration_minutes:number|null; max_session_duration_minutes:number|null;
  target_rir:number|null; requires_recovery_approval:boolean; state:ProgramPhaseState;
  days:ProgramDayInput[];
};
export type NormalizedProgram = {totalWeeks:number;plannedSessions:number;startDate:string;phases:NormalizedProgramPhase[]};

export class ProgramPhaseValidationError extends Error {
  constructor(message:string) { super(message); this.name="ProgramPhaseValidationError"; }
}
function invalid(message:string):never {throw new ProgramPhaseValidationError(message);}
function object(value:unknown,label:string):ObjectValue {
  if(!value||typeof value!=="object"||Array.isArray(value)) invalid(label+" must be an object.");
  return value as ObjectValue;
}
function boundedInteger(value:unknown,min:number,max:number,label:string):number {
  if(typeof value!=="number"||!Number.isInteger(value)||value<min||value>max) invalid(label+" must be a whole number between "+min+" and "+max+".");
  return value as number;
}
function optionalInteger(value:unknown,min:number,max:number,label:string):number|null {
  return value===undefined||value===null?null:boundedInteger(value,min,max,label);
}
function name(value:unknown,label:string):string{
  if(typeof value!=="string"||!value.trim()||value.trim().length>200) invalid(label+" is required (maximum 200 characters).");
  return (value as string).trim();
}
export function explicitProgramDate(value:unknown):string{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid("Schedule date must use YYYY-MM-DD.");
  const date=new Date(value+"T00:00:00Z");
  if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value)invalid("Schedule date is not a valid calendar date.");
  return value;
}
function plusDays(date:string,days:number){const value=new Date(date+"T00:00:00Z");value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);}
export function normalizeProgramPhases(raw:unknown):NormalizedProgram{
  const input=object(raw,"Program");
  const startDate=explicitProgramDate(input.start_date);
  if(!Array.isArray(input.phases)||input.phases.length<1||input.phases.length>16) invalid("Provide 1–16 program phases.");
  if(input.days!==undefined) invalid("Choose either a weekly structure or phases, not both.");
  if(input.days_per_week!==undefined)invalid("Phased programs specify training days within each phase, not a fixed days_per_week.");
  let totalWeeks=0,plannedSessions=0,totalItems=0,blocked=false;
  const phases=input.phases.map((rawPhase,index):NormalizedProgramPhase=>{
    const phase=object(rawPhase,"Phase");
    if(phase.phase_number!==index+1)invalid("Phases must be numbered consecutively in order from 1.");
    const weeks=boundedInteger(phase.duration_weeks,1,104,"Phase duration");
    const startWeek=totalWeeks+1,start=plusDays(startDate,totalWeeks*7);
    totalWeeks+=weeks;
    if(totalWeeks>104)invalid("Total program duration must not exceed 104 weeks.");
    if(phase.requires_recovery_approval!==undefined&&typeof phase.requires_recovery_approval!=="boolean")invalid("Recovery approval must be a boolean.");
    const requires=phase.requires_recovery_approval===true;
    if(index===0&&requires)invalid("The first phase cannot require prior-phase recovery approval.");
    if(requires)blocked=true;
    const fallback=optionalInteger(phase.session_duration_minutes??input.session_duration_minutes,1,1440,"Session duration");
    const min=optionalInteger(phase.min_session_duration_minutes,1,1440,"Minimum session duration")??fallback;
    const max=optionalInteger(phase.max_session_duration_minutes,1,1440,"Maximum session duration")??fallback;
    if(min!==null&&max!==null&&min>max) invalid("Minimum session duration cannot exceed maximum.");
    const rir=optionalInteger(phase.target_rir,0,20,"Target RIR");
    if(!Array.isArray(phase.days)||phase.days.length<1||phase.days.length>7)invalid("Each phase requires 1–7 training days.");
    const weekdays=new Set<Weekday>();
    const days=phase.days.map((value,dayIndex):ProgramDayInput=>{
      const day=object(value,"Training day");
      if(day.day_number!==dayIndex+1)invalid("Training days must be numbered consecutively in order.");
      const weekday=normalizeWorkoutWeekday(day.weekday);
      if(!weekday)invalid("Each phase day needs a valid full English weekday.");
      if(weekdays.has(weekday))invalid("Weekdays must be unique within each phase.");
      weekdays.add(weekday);
      const blocks:Partial<Record<ProgramBlock,ProgramExerciseInput[]>>={};
      let itemCount=0;
      for(const block of PROGRAM_BLOCKS){
        const values=day[block];if(values===undefined)continue;
        if(!Array.isArray(values))invalid(block+" must be an array.");
        blocks[block]=values.map(value=>{
          const ex=object(value,"Exercise");
          optionalInteger(ex.sets,1,50,"Sets");optionalInteger(ex.rest_seconds,0,86400,"Rest seconds");
          optionalInteger(ex.target_rir,0,20,"Target RIR");optionalInteger(ex.duration_seconds,1,86400,"Exercise duration");
          if(ex.reps!==undefined&&(typeof ex.reps!=="string"||!ex.reps.trim()))invalid("Repetitions must be nonempty text.");
          return {...ex,exercise_name:name(ex.exercise_name,"Exercise name")};
        });
        itemCount+=values.length;
      }
      if(itemCount<1||itemCount>50)invalid("Each training day requires 1–50 activities.");
      totalItems+=itemCount;
      if(totalItems>200)invalid("Program cannot exceed 200 template activities.");
      const duration=optionalInteger(day.session_duration_minutes,1,1440,"Day duration")??max??min;
      if(duration!==null&&((min!==null&&duration<min)||(max!==null&&duration>max)))invalid("Day duration must fit its phase session-duration range.");
      return {...day,...blocks,day_number:dayIndex+1,day_name:name(day.day_name,"Training day name"),weekday,...(duration===null?{}:{session_duration_minutes:duration})};
    });
    plannedSessions+=weeks*days.length;
    return {phase_number:index+1,name:name(phase.name,"Phase name"),duration_weeks:weeks,start_week:startWeek,start_date:start,
      min_session_duration_minutes:min,max_session_duration_minutes:max,target_rir:rir,requires_recovery_approval:requires,state:blocked?"awaiting_recovery":"approved",days};
  });
  if(input.duration_weeks!==undefined&&input.duration_weeks!==totalWeeks)invalid("Program duration must equal the sum of phase durations.");
  return {totalWeeks,plannedSessions,startDate,phases};
}

/** Draft/preview calculation only. Server SQL owns persisted schedule; conditional phases are not scheduled. */
export function expandProgramPhases(phases:readonly NormalizedProgramPhase[]){
  return phases.flatMap(phase=>{
    if(phase.state!=="approved")return[];
    const dow=new Date(phase.start_date+"T00:00:00Z").getUTCDay();
    return Array.from({length:phase.duration_weeks},(_,index)=>phase.days.map(day=>({phase_number:phase.phase_number,week_index:phase.start_week+index,day_number:day.day_number,date:plusDays(phase.start_date,index*7+(WORKOUT_WEEKDAYS.indexOf(day.weekday)-dow+7)%7),title:day.day_name}))).flat();
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.day_number-b.day_number);
}

/** Only an approved phase whose actual date range contains the date supplies a weekly template. */
export function programDaysForDate(plan:UserWorkoutPlan|null|undefined,date:string){
  if(!plan)return [];
  if(!plan.program_start_date)return plan.days;
  const phase=plan.program_phases?.find(p=>p.state==="approved"&&date>=p.start_date&&date<plusDays(p.start_date,p.duration_weeks*7));
  return phase?plan.days.filter(day=>day.program_phase_id===phase.id):[];
}

export type ProgramOccurrenceIdentity = {program_phase_id:string;plan_day_id:string;scheduled_date:string};
export function scheduledProgramDayForDate(plan:UserWorkoutPlan|null|undefined,date:string,occurrences?:readonly ProgramOccurrenceIdentity[]|null){
  if(!plan)return null;
  const candidates=programDaysForDate(plan,date).filter(day=>day.exercises.length>0);
  if(!plan.program_start_date){
    const weekday=WORKOUT_WEEKDAYS[new Date(date+"T00:00:00Z").getUTCDay()];
    return candidates.find(day=>day.weekday===weekday)??null;
  }
  // An approved, materialized occurrence owns the calendar date, not the
  // repeating template weekday. Missing/stale schedule data never fabricates a session.
  const occurrence=occurrences?.find(row=>row.scheduled_date===date&&candidates.some(day=>day.id===row.plan_day_id&&day.program_phase_id===row.program_phase_id));
  return candidates.find(day=>day.id===occurrence?.plan_day_id)??null;
}

export function phasedProgramSummary(plan:UserWorkoutPlan,language:"en"|"de"|"ar"){
 const labels={en:["Training phases","Planned sessions"],de:["Trainingsphasen","Geplante Einheiten"],ar:["مراحل التدريب","الحصص المخططة"]}[language];
 const phases=plan.program_phases??[];
 return `${labels[0]}: ${phases.length} · ${labels[1]}: ${phases.reduce((count,phase)=>count+phase.duration_weeks*plan.days.filter(day=>day.program_phase_id===phase.id).length,0)}`;
}
