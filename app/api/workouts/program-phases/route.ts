import { NextResponse } from "next/server";
import { requireEligibleUser } from "@/lib/integrations/env";
import { createPhasedWorkoutProgram,editPhasedWorkoutProgram,transitionPhasedWorkoutProgram } from "@/services/workouts/program-phases/server";
import { ProgramPhaseValidationError } from "@/lib/workouts/program-phases";
import { WorkoutCatalogResolutionError } from "@/lib/mcp/workout-catalog";

export async function POST(request:Request){
  const context=await requireEligibleUser(request);
  if(context instanceof NextResponse)return context;
  try {
    const body=await request.json();
    if(!body||typeof body!=="object"||Array.isArray(body))throw new ProgramPhaseValidationError("Invalid program request.");
    const actor={supabase:context.supabase,userId:context.user.id};
    if(body.operation==="create")return NextResponse.json(await createPhasedWorkoutProgram(actor,body,"manual"),{status:201});
    if(body.operation==="edit")return NextResponse.json(await editPhasedWorkoutProgram(actor,body));
    if(body.operation==="transition")return NextResponse.json(await transitionPhasedWorkoutProgram(actor,body));
    throw new ProgramPhaseValidationError("Unknown program operation.");
  }catch(error){
    const message=error instanceof Error?error.message:"Training program operation failed.";
    return NextResponse.json({error:message},{status:error instanceof ProgramPhaseValidationError||error instanceof WorkoutCatalogResolutionError?400:409});
  }
}
