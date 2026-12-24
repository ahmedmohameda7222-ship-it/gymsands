import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {loadOwnedCustomExercise} from "@/lib/mcp/custom-exercise";
import { createWorkoutCatalogResolver, WorkoutCatalogResolutionError } from "@/lib/mcp/workout-catalog";
import { defaultExerciseInstructions } from "@/data/workouts";
import { normalizeProgramPhases, explicitProgramDate, ProgramPhaseValidationError, PROGRAM_BLOCKS, type NormalizedProgramPhase, type ProgramBlock } from "@/lib/workouts/program-phases";
import { resolveReviewedAdvancedMappingIdentity } from "@/lib/train/muscle-intelligence/advanced-mapping-registry";

type Actor = {supabase:SupabaseClient;userId:string};
type Entry = Record<string,unknown>;
type ResolvedPhase = Omit<NormalizedProgramPhase,"days"> & {days:Array<{day_number:number;day_name:string;weekday:string;focus:string|null;notes:string|null;session_duration_minutes:number|null;exercises:Entry[]}>};
function blockKind(block:ProgramBlock){return block==="exercises"?"strength":block==="mobility"?"warmup":block==="stretching"?"cooldown":block;}
function str(value:unknown){return typeof value==="string"&&value.trim()?value.trim():null;}
function obj(value:unknown):Entry {return value&&typeof value==="object"&&!Array.isArray(value)?value as Entry:{};}
function list(value:unknown):Entry[]{return Array.isArray(value)?value.map(obj):[];}
export async function resolveProgramPhaseExercises(actor:Actor,phases:readonly NormalizedProgramPhase[],locale="en",resolveOwnedExisting=false){
  const resolver=createWorkoutCatalogResolver(actor);
  let mappedExercisesCount=0,savedExercisesCount=0;
  const resolved:ResolvedPhase[]=[];
  for(const phase of phases){
    const days:ResolvedPhase["days"]=[];
    for(const day of phase.days){
      const items=PROGRAM_BLOCKS.flatMap(block=>(day[block]??[]).map(item=>({block,item})));
      const exercises:Entry[]=[];
      for(let offset=0;offset<items.length;offset+=6){
        const batch=await Promise.all(items.slice(offset,offset+6).map(async({block,item})=>{
          const kind=blockKind(block);
          const custom=item.exercise_source==="custom"||(resolveOwnedExisting&&item.exercise_source===undefined&&item.exercise_id)?await loadOwnedCustomExercise(actor,str(item.exercise_id)??"",item.exercise_name):null;
          if(custom?.workloadModel==="resistance_sets"&&(kind!=="strength"||item.duration_seconds!=null))throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","This personal exercise requires a resistance strength block.");
          if(custom?.workloadModel==="duration_exposure"&&item.duration_seconds==null)throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","This timed personal exercise requires explicit duration_seconds.");
          const workout=item.exercise_source==="custom"?custom:custom??await resolver.resolve(item.exercise_name,str(item.exercise_id)??undefined,str(item.equipment)??undefined,locale,kind);
          if(!workout)throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","Owned custom exercise ID and exact name are required.");
          if(workout.planHeatmapMapped??Boolean(resolveReviewedAdvancedMappingIdentity({id:workout.id})))mappedExercisesCount++;
          savedExercisesCount++;
          return {source_workout_id:workout.id,exercise_name:workout.name,category:workout.category||kind,block_type:kind,
            activity_kind:block==="exercises"?"strength":block,target_muscle:workout.target_muscle||workout.muscle_category||null,equipment:workout.equipment_required||workout.equipment||null,
            sets:item.sets??(kind==="strength"?3:1),reps:item.duration_seconds!=null?null:item.reps??(kind==="strength"?"8-12":"1"),rest_seconds:item.rest_seconds??(kind==="strength"?75:0),target_rir:item.target_rir??(kind==="strength"?phase.target_rir:null),
            duration_seconds:item.duration_seconds??null,weight:str(item.weight),tempo:str(item.tempo),notes:str(item.notes),instructions:workout.instructions||defaultExerciseInstructions,
            exercise_url:workout.exercise_url??null,video_url:workout.video_url??null,custom_video_url:null};
        }));
        exercises.push(...batch);
      }
      days.push({day_number:day.day_number,day_name:day.day_name,weekday:day.weekday,focus:str(day.focus),notes:str(day.notes),session_duration_minutes:day.session_duration_minutes??null,exercises});
    }
    resolved.push({...phase,days});
  }
  return {phases:resolved,mappedExercisesCount,savedExercisesCount,savedDaysCount:resolved.reduce((sum,p)=>sum+p.days.length,0)};
}
function readbackMatches(saved:Entry,resolved:ResolvedPhase[]){
  const phases=list(saved.phases);
  return phases.length===resolved.length&&resolved.every((phase,i)=>{
    const actual=phases[i];const days=list(actual.days);
    return actual.phase_number===phase.phase_number&&actual.duration_weeks===phase.duration_weeks&&actual.start_week===phase.start_week&&actual.start_date===phase.start_date&&actual.state===phase.state&&actual.target_rir===phase.target_rir
      &&days.length===phase.days.length&&phase.days.every((day,j)=>{
        const returned=days[j];const exercises=list(returned.exercises);
        return returned.weekday===day.weekday&&returned.day_name===day.day_name&&returned.phase_day_number===day.day_number&&returned.session_duration_minutes===day.session_duration_minutes&&exercises.length===day.exercises.length&&day.exercises.every((exercise,k)=>{
          const current=exercises[k];
          return ["source_workout_id","exercise_name","sets","reps","rest_seconds","target_rir","duration_seconds","activity_kind","block_type"].every(key=>current[key]===exercise[key]);
        });
      });
  });
}
export async function createPhasedWorkoutProgram(actor:Actor,input:Entry,source:"manual"|"chatgpt"){
  if(input.activate!==undefined&&typeof input.activate!=="boolean")throw new ProgramPhaseValidationError("activate must be a boolean.");
  const name=str(input.name);
  if(!name||name.length>200)throw new ProgramPhaseValidationError("Program name is required.");
  const normalized=normalizeProgramPhases(input);
  const resolved=await resolveProgramPhaseExercises(actor,normalized.phases,str(input.locale)??"en");
  const {data,error}=await actor.supabase.rpc("create_workout_program_atomic",{p_user_id:actor.userId,p_plan:{name,goal:str(input.goal),description:str(input.description),source,idempotency_key:str(input.idempotency_key),duration_weeks:normalized.totalWeeks,phases:resolved.phases},p_activate:input.activate!==false,p_schedule_start_date:normalized.startDate});
  if(error||!data)throw Error(error?.message??"Could not create phased workout program.");
  const saved=obj(data);
  if(typeof saved.id!=="string"||!readbackMatches(saved,resolved.phases))throw new ProgramReadbackError(typeof saved.id==="string"?saved.id:null);
  return {plan:saved,plan_id:saved.id,phase_count:resolved.phases.length,saved_days_count:resolved.savedDaysCount,saved_exercises_count:resolved.savedExercisesCount,mapped_exercises_count:resolved.mappedExercisesCount,unmapped_exercises_count:resolved.savedExercisesCount-resolved.mappedExercisesCount,planned_sessions_count:normalized.plannedSessions,scheduled_sessions_count:Number(saved.scheduled_sessions_created??0),pending_phase_count:resolved.phases.filter(phase=>phase.state==="awaiting_recovery").length};
}
export class ProgramReadbackError extends Error{
  constructor(readonly planId:string|null){super("Plan may have been saved, but its phase/exercise readback could not be verified. Review the saved plan before retrying.");this.name="ProgramReadbackError";}
}

export async function transitionPhasedWorkoutProgram(actor:Actor,input:Entry){
  const planId=str(input.plan_id),phaseId=str(input.phase_id),version=str(input.expected_updated_at),action=input.action;
  if(input.confirm!==true||!planId||!phaseId||!version||(action!=="approve"&&action!=="postpone"))throw new ProgramPhaseValidationError("Explicit confirmed transition and current plan version required.");
  const {data,error}=await actor.supabase.rpc("transition_workout_program_phase_atomic",{p_user_id:actor.userId,p_plan_id:planId,p_phase_id:phaseId,p_action:action,p_start_date:explicitProgramDate(input.start_date),p_expected_updated_at:version});
  if(error||!data)throw Error(error?.message??"Could not transition training phase.");
  const saved=obj(data);
  return {plan_id:planId,phase_id:phaseId,action,scheduled_sessions_count:Number(saved.scheduled_sessions_created??0),updated_at:String(saved.updated_at)};
}
export async function editPhasedWorkoutProgram(actor:Actor,input:Entry){
  const planId=str(input.plan_id),phaseId=str(input.phase_id),version=str(input.expected_updated_at);
  if(!planId||!phaseId||!version)throw new ProgramPhaseValidationError("Plan, phase and current version required.");
  const phase=obj(input.phase);
  const normalized=normalizeProgramPhases({start_date:input.start_date,phases:[{...phase,phase_number:1,requires_recovery_approval:false}]});
  const resolved=await resolveProgramPhaseExercises(actor,normalized.phases,str(input.locale)??"en",true);
  const {data,error}=await actor.supabase.rpc("save_workout_program_phase_atomic",{p_user_id:actor.userId,p_plan_id:planId,p_phase_id:phaseId,p_expected_updated_at:version,p_phase:resolved.phases[0]});
  if(error||!data)throw Error(error?.message??"Could not edit training phase.");
  return obj(data);
}
