"use client";
import { supabase } from "@/lib/supabase/client";

export async function mutateWorkoutProgram(input:Record<string,unknown>){
  if(!supabase)throw Error("Database unavailable.");
  const {data,error}=await supabase.auth.getSession();
  if(error||!data.session)throw Error("Sign in again before saving this program.");
  const response=await fetch("/api/workouts/program-phases",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(input)});
  const result=await response.json();
  if(!response.ok)throw Error(result.error??"Training program operation failed.");
  return result;
}

export type WorkoutProgramOccurrence = {id:string;program_phase_id:string;plan_day_id:string;scheduled_date:string;status:string};
export async function readWorkoutProgramOccurrences(userId:string,planId:string,range?:{start:string;end:string}){
  if(!supabase)throw Error("Workout schedule is unavailable.");
  let query=supabase.from("user_workout_sessions").select("id,program_phase_id,plan_day_id,scheduled_date,status").eq("user_id",userId).eq("user_workout_plan_id",planId);
  if(range)query=query.gte("scheduled_date",range.start).lte("scheduled_date",range.end);
  const {data,error}=await query.order("scheduled_date",{ascending:true}).limit(800);
  if(error)throw error;
  return (data??[]) as WorkoutProgramOccurrence[];
}
