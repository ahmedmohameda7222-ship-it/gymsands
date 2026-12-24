import {createMcpCustomExercise,loadOwnedCustomExercise,searchMcpCustomExercises,identifyOwnedPlanExercises} from "./custom-exercise";
import { createPhasedWorkoutProgram, transitionPhasedWorkoutProgram, ProgramReadbackError } from "@/services/workouts/program-phases/server";
import { ProgramPhaseValidationError } from "@/lib/workouts/program-phases";
import type { McpContext } from "@/lib/mcp/auth";
import {
  asObject,
  cleanDate,
  cleanMealType,
  getArray,
  getNumber,
  getOptionalNumber,
  getOptionalString,
  getString,
  requireConfirmation,
  type JsonObject
} from "@/lib/mcp/schemas";
import { fail, num, ok, sumMacros, type MacroTotals, type McpToolResult } from "@/lib/mcp/tool-helpers";
import { createWorkoutCatalogResolver, WorkoutCatalogResolutionError } from "@/lib/mcp/workout-catalog";
import { resolveReviewedAdvancedMappingIdentity } from "@/lib/train/muscle-intelligence/advanced-mapping-registry";
import { normalizeWorkoutWeekday } from "@/lib/workouts/weekday";
import { defaultExerciseInstructions } from "@/data/workouts";
import { listFoodLibraryForMcp, normalizeFoodSearchText, type FoodLibraryCandidate } from "@/services/nutrition-v1/server/food-library";

type FoodCandidate = {
  id: string;
  source: "global" | "user";
  food_name: string;
  serving_size: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

function normalizeFood(row: FoodLibraryCandidate): FoodCandidate {
  return {
    id: row.id,
    source: row.source === "catalog" ? "global" : "user",
    food_name: row.name,
    serving_size: row.servingLabel ?? "",
    calories: row.nutrition.calories ?? 0,
    protein_g: row.nutrition.protein_g ?? 0,
    carbs_g: row.nutrition.carbs_g ?? 0,
    fat_g: row.nutrition.fat_g ?? 0
  };
}

function scaleFood(food: FoodCandidate, quantity: number) {
  return {
    food_item_id: food.source === "global" ? food.id : null,
    user_food_item_id: food.source === "user" ? food.id : null,
    food_name: food.food_name,
    serving_size: food.serving_size,
    quantity,
    calories: Number((food.calories * quantity).toFixed(2)),
    protein_g: Number((food.protein_g * quantity).toFixed(2)),
    carbs_g: Number((food.carbs_g * quantity).toFixed(2)),
    fat_g: Number((food.fat_g * quantity).toFixed(2))
  };
}

async function findFood(ctx: McpContext, query: string, limit = 5): Promise<{ exact?: FoodCandidate; candidates: FoodCandidate[] }> {
  const cleanQuery = normalizeFoodSearchText(query);
  if (!cleanQuery) throw new Error("food_name is required.");

  const page = await listFoodLibraryForMcp(ctx.supabase, ctx.connectionId, {
    query: cleanQuery,
    locale: "en",
    marketScopeCode: null,
    limit,
    scope: "all",
  });
  const candidates = page.items.slice(0, limit).map(normalizeFood);
  const exact = candidates.find((food) => normalizeFoodSearchText(food.food_name) === cleanQuery) ?? (candidates.length === 1 ? candidates[0] : undefined);
  return { exact, candidates };
}

async function targets(ctx: McpContext) {
  const { data, error } = await ctx.supabase.from("calorie_targets").select("*").eq("user_id", ctx.userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

async function waterLogged(ctx: McpContext, date: string) {
  const { data, error } = await ctx.supabase.from("water_logs").select("amount_ml").eq("user_id", ctx.userId).eq("log_date", date);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<Record<string, unknown>>).reduce((sum, row) => sum + num(row.amount_ml), 0);
}

async function caloriesForDate(ctx: McpContext, date: string) {
  const [target, logs] = await Promise.all([
    targets(ctx),
    ctx.supabase.from("food_logs").select("*").eq("user_id", ctx.userId).eq("log_date", date)
  ]);
  if (logs.error) throw new Error(logs.error.message);
  const totals = sumMacros((logs.data ?? []) as Array<Record<string, unknown>>);
  const dailyTarget = target ? num(target.daily_calories) : null;
  return {
    date,
    target: dailyTarget,
    consumed: totals.calories,
    remaining: dailyTarget === null ? null : Math.max(0, dailyTarget - totals.calories),
    needs_target_setup: dailyTarget === null,
    macros: { ...totals, targets: target },
    logs: logs.data ?? []
  };
}

async function requirePlan(ctx: McpContext, planId: string) {
  const { data, error } = await ctx.supabase.from("user_workout_plans").select("*").eq("id", planId).eq("user_id", ctx.userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Workout plan not found for this user.");
  return data as Record<string, unknown>;
}

async function requireDay(ctx: McpContext, dayId: string) {
  const { data, error } = await ctx.supabase.from("user_workout_plan_days").select("*").eq("id", dayId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Workout plan day not found.");
  await requirePlan(ctx, String(data.plan_id));
  return data as Record<string, unknown>;
}

async function requireExercise(ctx: McpContext, exerciseId: string) {
  const { data, error } = await ctx.supabase.from("user_workout_plan_exercises").select("*").eq("id", exerciseId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Plan exercise not found.");
  await requireDay(ctx, String(data.plan_day_id));
  return data as Record<string, unknown>;
}

async function requireWorkoutSession(ctx: McpContext, sessionId: string) {
  const { data, error } = await ctx.supabase
    .from("workout_sessions")
    .select("id,user_id,scheduled_session_id,plan_day_id,status")
    .eq("id", sessionId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Workout session not found for this user.");
  return data as Record<string, unknown>;
}

async function getFullPlan(ctx: McpContext, planId: string, input:JsonObject={}) {
  const plan = await requirePlan(ctx, planId);
  let dayQuery=ctx.supabase.from("user_workout_plan_days").select("*").eq("plan_id",planId).is("archived_at",null);
  const phaseId=getOptionalString(input,"phase_id");
  if(phaseId){if(!plan.program_start_date)throw new Error("This plan has no training phases.");dayQuery=dayQuery.eq("program_phase_id",phaseId);}
  const {data:days,error:daysError}=await dayQuery.order("day_number",{ascending:true});
  if (daysError) throw new Error(daysError.message);
  const dayIds = (days ?? []).map((day) => String(day.id));
  const exercises = dayIds.length ? await ctx.supabase.from("user_workout_plan_exercises").select("*").in("plan_day_id", dayIds).is("archived_at", null).order("sort_order", { ascending: true }) : { data: [], error: null };
  if (exercises.error) throw new Error(exercises.error.message);
  if(plan.program_start_date){
    const phases=await ctx.supabase.from("user_workout_program_phases").select("*").eq("plan_id",planId).order("phase_number",{ascending:true});
    if(phases.error)throw new Error(phases.error.message);
    if(phaseId&&!(phases.data??[]).some(p=>p.id===phaseId))throw new Error("Training phase was not found in this plan.");
    const occurrences=await ctx.supabase.from("user_workout_sessions").select("id,program_phase_id,status,scheduled_date,plan_day_id").eq("user_id",ctx.userId).eq("user_workout_plan_id",planId).order("scheduled_date",{ascending:true}).limit(800);
    if(occurrences.error)throw new Error(occurrences.error.message);
    const allDays=days??[],allExercises=exercises.data??[];
    const dayOffset=Math.max(0,Math.floor(getOptionalNumber(input,"day_offset")??0)),exerciseOffset=Math.max(0,Math.floor(getOptionalNumber(input,"exercise_offset")??0));
    const progress=(phases.data??[]).map(phase=>{
      const rows=(occurrences.data??[]).filter(row=>row.program_phase_id===phase.id);
      return {...phase,scheduled_sessions_count:rows.length,completed_sessions_count:rows.filter(row=>row.status==="completed").length,skipped_sessions_count:rows.filter(row=>row.status==="skipped").length};
    });
    return {plan,days:allDays.slice(dayOffset,dayOffset+100),exercises:await identifyOwnedPlanExercises(ctx,allExercises.slice(exerciseOffset,exerciseOffset+100)),phases:progress,day_total:allDays.length,exercise_total:allExercises.length,day_offset:dayOffset,exercise_offset:exerciseOffset,has_more_days:allDays.length>dayOffset+100,has_more_exercises:allExercises.length>exerciseOffset+100,scheduled_occurrences:(occurrences.data??[]).filter(row=>(!phaseId||row.program_phase_id===phaseId)&&row.status==="scheduled").slice(0,100).map(row=>({...row,scheduled_session_id:row.id}))};
  }
  return { plan, days: days ?? [], exercises: await identifyOwnedPlanExercises(ctx,exercises.data ?? []) };
}

function withPerformedDuration(input:JsonObject):JsonObject{
  const {duration_seconds,...rest}=input;
  if(duration_seconds===undefined)return rest;
  if(typeof duration_seconds!=="number"||!Number.isFinite(duration_seconds)||duration_seconds<=0||duration_seconds>86400)throw new Error("Performed duration must be between 0 and 86400 seconds.");
  const metrics=[{metric_key:"duration_seconds",value:duration_seconds}];
  if(typeof rest.reps==="number")metrics.push({metric_key:"repetitions",value:rest.reps});
  if(typeof rest.weight_kg==="number")metrics.push({metric_key:"external_load_kg",value:rest.weight_kg});
  return {...rest,performance_metrics:metrics.map(metric=>({...metric,metric_version:1,side:"none",source:"chatgpt"}))};
}

function exerciseRow(planDayId: string, input: JsonObject, blockType: string) {
  const order = getOptionalNumber(input, "order_index") ?? getOptionalNumber(input, "sort_order") ?? 1;
  return {
    plan_day_id: planDayId,
    workout_id: null,
    exercise_name: getOptionalString(input, "exercise_name") ?? getOptionalString(input, "name") ?? getString(input, "title"),
    category: getOptionalString(input, "block_type") ?? blockType,
    block_type: getOptionalString(input, "block_type") ?? blockType,
    target_muscle: getOptionalString(input, "target_muscle") ?? null,
    equipment: getOptionalString(input, "equipment") ?? null,
    sets: getOptionalNumber(input, "sets") ?? null,
    reps: getOptionalString(input, "reps") ?? null,
    weight: getOptionalString(input, "weight") ?? null,
    rest_seconds: getOptionalNumber(input, "rest_seconds") ?? null,
    tempo: getOptionalString(input, "tempo") ?? null,
    instructions: getOptionalString(input, "instructions") ?? null,
    exercise_url: getOptionalString(input, "exercise_url") ?? null,
    video_url: getOptionalString(input, "custom_video_url") ?? null,
    custom_video_url: getOptionalString(input, "custom_video_url") ?? null,
    sort_order: order,
    order_index: order,
    notes: getOptionalString(input, "notes") ?? null
  };
}

async function insertBlock(ctx: McpContext, dayId: string, blockType: string, items: JsonObject[]) {
  if (!items.length) return [];
  await requireDay(ctx, dayId);
  const rows = items.map((item, index) => exerciseRow(dayId, { order_index: index + 1, ...item }, blockType));
  const { data, error } = await ctx.supabase.from("user_workout_plan_exercises").insert(rows).select("*");
  if (error) throw new Error(error.message);
  return data ?? [];
}

function itemsFrom(day: JsonObject, names: string[]) {
  for (const name of names) {
    const items = getArray<JsonObject>(day, name);
    if (items.length) return items;
  }
  return [];
}

function planDayItems(day: JsonObject) {
  return [
    ...itemsFrom(day, ["warmup", "warm_up"]),
    ...itemsFrom(day, ["exercises", "strength", "main_workout"]),
    ...itemsFrom(day, ["cardio", "cardio_finisher"]),
    ...itemsFrom(day, ["cooldown", "cool_down", "stretching"])
  ];
}

function importedExerciseName(item: JsonObject) {
  return getOptionalString(item, "exercise_name") ?? getOptionalString(item, "name") ?? getOptionalString(item, "title") ?? "";
}

function validateChatGptPlanInput(days: JsonObject[]) {
  const allItems = days.flatMap(planDayItems);
  const itemCount = allItems.length;
  const unnamedCount = allItems.filter((item) => importedExerciseName(item).trim().length === 0).length;
  if (!itemCount) return "The imported plan has days but no workout blocks. Add warmup, exercises, cardio, or cooldown items before saving.";
  if (unnamedCount) return `The imported plan has ${unnamedCount} workout item${unnamedCount === 1 ? "" : "s"} without an exercise name. Add exercise_name, name, or title before saving.`;
  return null;
}

async function saveChatGptPlan(ctx: McpContext, input: JsonObject) {
  const rawDays = getArray<JsonObject>(input, "days");
  if (!rawDays.length) return fail("missing_required_input", "Provide a full ChatGPT-created plan object with days.");
  const validationError = validateChatGptPlanInput(rawDays);
  if (validationError) return fail("invalid_workout_plan", validationError);
  const activate = input.activate !== false;
  const days = [...rawDays].sort((a,b)=>getNumber(a,"day_number")-getNumber(b,"day_number"));
  const normalizedWeekdays = days.map(day => normalizeWorkoutWeekday(day.weekday));
  const selectedWeekdays = normalizedWeekdays.filter(weekday => weekday !== null);
  const dayItems = days.map(planDayItems);
  const count = dayItems.reduce((sum,items)=>sum+items.length,0);
  if(days.length>7 || dayItems.some(items=>!items.length||items.length>50) || count>200 || days.some((day,index)=>getNumber(day,"day_number")!==index+1 || !getString(day,"day_name").trim()) || (input.days_per_week!==undefined&&getNumber(input,"days_per_week")!==days.length)) return fail("invalid_workout_plan","Provide 1–7 numbered training days in order, each with a name and 1–50 exercises (at most 200 total), and matching days_per_week.");
  if (days.some((day, index) => day.weekday !== undefined && normalizedWeekdays[index] === null))
    return fail("invalid_workout_plan", "A supplied weekday must be a full English name, Monday through Sunday.");
  if (new Set(selectedWeekdays).size !== selectedWeekdays.length)
    return fail("invalid_workout_plan", "Each supplied weekday must be unique within the workout plan.");
  if (activate && selectedWeekdays.length !== days.length)
    return fail("invalid_workout_plan", "An active workout plan requires an explicit weekday for every training day.");
  const positiveInteger = (value: unknown, min: number, max: number) => value === undefined || (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max);
  if (!positiveInteger(input.duration_weeks,1,104) || !positiveInteger(input.session_duration_minutes,1,1440) || days.some(day=>!positiveInteger(day.session_duration_minutes,1,1440)) || dayItems.flat().some(item=>!positiveInteger(item.sets,1,50)||!positiveInteger(item.rest_seconds,0,86400))) return fail("invalid_workout_plan","Workout duration, sets, rest seconds and session minutes must be valid whole numbers.");
  const explicitDate=getString(input,"start_date");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(explicitDate))return fail("invalid_workout_plan","Provide the exact user-local schedule start date as YYYY-MM-DD, not today or an inferred date.");
  const scheduleStartDate = cleanDate(explicitDate);
  const locale=getOptionalString(input,"locale")??"en";
  let mappedExercisesCount=0;
  try {
    const resolver=createWorkoutCatalogResolver(ctx);
    // Resolve the complete plan before making the first persistent write. Bound concurrency and reuse repeated lookups.
    const blocks = days.map(day=>([
      ["warmup",itemsFrom(day,["warmup","warm_up"])], ["strength",itemsFrom(day,["exercises","strength","main_workout"])],
      ["cardio",itemsFrom(day,["cardio","cardio_finisher"])], ["cooldown",itemsFrom(day,["cooldown","cool_down","stretching"])]
    ] as Array<[string,JsonObject[]]>).flatMap(([block,items])=>items.map(item=>({block,item}))));
    const flattened=blocks.flat();
    const resolved = [] as Array<ReturnType<typeof exerciseRow>&{source_workout_id:string}>;
    for(let offset=0;offset<flattened.length;offset+=6) {
      const batch=await Promise.all(flattened.slice(offset,offset+6).map(async ({block,item})=>{
        if(item.exercise_source==="custom"&&block!=="strength")throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","Personal heatmap mappings support resistance-set exercises only; use a Library activity for non-strength blocks.");
        const workout=item.exercise_source==="custom"?await loadOwnedCustomExercise(ctx,getString(item,"exercise_id"),importedExerciseName(item)):await resolver.resolve(importedExerciseName(item),getOptionalString(item,"exercise_id"),getOptionalString(item,"equipment"),locale,block);
        if(workout&&"workloadModel" in workout&&workout.workloadModel==="duration_exposure")throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","Timed personal exercises require phases with explicit duration_seconds.");
        if(!workout)throw new WorkoutCatalogResolutionError("exercise_identity_mismatch","Owned custom exercise ID and exact name are required.");
        if(workout.planHeatmapMapped ?? Boolean(resolveReviewedAdvancedMappingIdentity({id:workout.id}))) mappedExercisesCount++;
        const row=exerciseRow("rpc",item,block);
        return {...row,source_workout_id:workout.id,exercise_name:workout.name,category:workout.category||block,block_type:block,target_muscle:workout.target_muscle||workout.muscle_category||null,equipment:workout.equipment_required||workout.equipment||null,instructions:workout.instructions||defaultExerciseInstructions,exercise_url:workout.exercise_url??null,sets:row.sets??3,reps:row.reps??"8-12",rest_seconds:row.rest_seconds??75};
      }));
      resolved.push(...batch);
    }
    let cursor=0;
    const rpcDays = days.map((day, index) => {
      const end = cursor + blocks[index].length;
      const exercises = resolved.slice(cursor, end).map(({ plan_day_id: _planDayId, ...exercise }, i) => ({ ...exercise, sort_order: i + 1, order_index: i + 1 }));
      cursor = end;
      return {
        day_name: getString(day, "day_name").trim(),
        weekday: normalizedWeekdays[index],
        focus: getOptionalString(day, "focus") ?? null,
        session_duration_minutes: getOptionalNumber(day,"session_duration_minutes") ?? getOptionalNumber(input,"session_duration_minutes") ?? null,
        notes: getOptionalString(day,"notes") ?? null,
        exercises
      };
    });
    const { data: plan,error }=await ctx.supabase.rpc("create_workout_plan_atomic",{p_user_id:ctx.userId,p_plan:{name:getString(input,"name"),goal:getOptionalString(input,"goal")??null,description:getOptionalString(input,"description")??null,source:"chatgpt",chatgpt_source:true,program_duration_weeks:getOptionalNumber(input,"duration_weeks")??getOptionalNumber(input,"desired_duration_weeks")??null,duration_weeks:getOptionalNumber(input,"duration_weeks")??getOptionalNumber(input,"desired_duration_weeks")??1,days_per_week:days.length,session_duration_minutes:getOptionalNumber(input,"session_duration_minutes")??null,days:rpcDays},p_activate:activate,p_schedule_start_date:scheduleStartDate});
    if(error||!plan)throw new Error(error?.message??"Could not save workout plan.");
    const savedPlan=plan as Record<string,unknown>;
    const savedDays=getArray<JsonObject>(savedPlan,"days");
    const matched=savedDays.length===rpcDays.length&&rpcDays.every((day,i)=>{
      const persisted=savedDays[i];
      const rows=getArray<JsonObject>(persisted,"exercises");
      return persisted.day_name===day.day_name&&(persisted.weekday??null)===day.weekday&&(persisted.focus??null)===day.focus&&rows.length===day.exercises.length&&day.exercises.every((exercise,j)=>{
        const saved=rows[j];
        return saved.source_workout_id===exercise.source_workout_id&&saved.exercise_name===exercise.exercise_name&&saved.sets===exercise.sets&&saved.reps===exercise.reps&&saved.rest_seconds===exercise.rest_seconds;
      });
    });
    if(!matched||typeof savedPlan.id!=="string") return fail("workout_plan_readback_mismatch",`Plan save may have completed, but its stored exercise identities or prescription could not be confirmed${typeof savedPlan.id==="string"?` (plan ${savedPlan.id})`:""}. Review this plan before retrying; do not create a duplicate.`);
    return ok({success:true,ok:true,plan_id:savedPlan.id,saved_days_count:rpcDays.length,saved_exercises_count:count,mapped_exercises_count:mappedExercisesCount,unmapped_exercises_count:count-mappedExercisesCount,...(count!==mappedExercisesCount?{next_step_hint:"Some valid catalog exercises do not have a reviewed plan heatmap mapping. The plan was saved with verified exercise identities; do not claim complete heatmap coverage."}:{})});
  } catch(cause) {
    if(cause instanceof WorkoutCatalogResolutionError)return fail(cause.code,cause.message);
    throw cause;
  }
}

async function upsertTarget(ctx: McpContext, patch: Record<string, unknown>) {
  const { data, error } = await ctx.supabase.from("calorie_targets").upsert({ user_id: ctx.userId, ...patch }, { onConflict: "user_id" }).select("*").single();
  if (error) throw new Error(error.message);
  return data;
}


export async function executeMcpTool(ctx: McpContext, toolName: string, rawInput: unknown): Promise<McpToolResult> {
  const input = asObject(rawInput);

  try {
    switch (toolName) {
      case "get_plaivra_status":
        return ok({ ok: true, connected: true, user_id: ctx.userId, connection_id: ctx.connectionId, scopes: ctx.scopes, profile: ctx.profile });

      case "search_foods": {
        const { candidates } = await findFood(ctx, getString(input, "query"), Math.min(25, Math.max(1, getNumber(input, "limit", 10))));
        return ok({ ok: true, foods: candidates });
      }

      case "create_kitchen": {
        const { data, error } = await ctx.supabase.from("food_kitchens").insert({ user_id: ctx.userId, name: getString(input, "name"), is_system: false }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, kitchen: data });
      }

      case "get_kitchens": {
        const { data, error } = await ctx.supabase.from("food_kitchens").select("*").or(`user_id.eq.${ctx.userId},is_system.eq.true`).order("name", { ascending: true });
        if (error) throw new Error(error.message);
        return ok({ ok: true, kitchens: data ?? [] });
      }

      case "update_kitchen": {
        const { data, error } = await ctx.supabase.from("food_kitchens").update({ name: getString(input, "name") }).eq("id", getString(input, "kitchen_id")).eq("user_id", ctx.userId).eq("is_system", false).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, kitchen: data });
      }

      case "delete_kitchen": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        const { error } = await ctx.supabase.from("food_kitchens").delete().eq("id", getString(input, "kitchen_id")).eq("user_id", ctx.userId).eq("is_system", false);
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_kitchen_id: getString(input, "kitchen_id") });
      }

      case "assign_food_to_kitchen": {
        const { data, error } = await ctx.supabase.from("user_food_items").update({ kitchen_id: getString(input, "kitchen_id") }).eq("id", getString(input, "user_food_item_id")).eq("user_id", ctx.userId).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, food: data });
      }

      case "get_foods_by_kitchen": {
        const { data, error } = await ctx.supabase.from("user_food_items").select("*").eq("user_id", ctx.userId).eq("kitchen_id", getString(input, "kitchen_id")).order("food_name", { ascending: true });
        if (error) throw new Error(error.message);
        return ok({ ok: true, foods: data ?? [] });
      }

      case "create_custom_food": {
        const { data, error } = await ctx.supabase.from("user_food_items").insert({
          user_id: ctx.userId,
          food_name: getString(input, "food_name"),
          serving_size: getString(input, "serving_size"),
          calories: getNumber(input, "calories"),
          protein_g: getNumber(input, "protein_g"),
          carbs_g: getNumber(input, "carbs_g"),
          fat_g: getNumber(input, "fat_g"),
          category: getOptionalString(input, "category") ?? null,
          cuisine: getOptionalString(input, "cuisine") ?? null,
          kitchen_id: getOptionalString(input, "kitchen_id") ?? null,
          fiber_g: getOptionalNumber(input, "fiber_g") ?? null,
          sugar_g: getOptionalNumber(input, "sugar_g") ?? null,
          sodium_mg: getOptionalNumber(input, "sodium_mg") ?? null,
          notes: getOptionalString(input, "notes") ?? null
        }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, food: data });
      }

      case "add_food_log": {
        const mealType = cleanMealType(input.meal_type);
        const date = cleanDate(input.date);
        const items = getArray<JsonObject>(input, "items");
        if (!items.length) return fail("missing_required_input", "items is required.");
        const rows: Array<Record<string, unknown>> = [];
        const ambiguous: Array<Record<string, unknown>> = [];
        for (const item of items) {
          const match = await findFood(ctx, getString(item, "food_name"), 5);
          if (!match.exact) {
            ambiguous.push({ requested: item, candidates: match.candidates });
            continue;
          }
          rows.push({ user_id: ctx.userId, log_date: date, meal_type: mealType, ...scaleFood(match.exact, getNumber(item, "quantity", 1)), notes: getOptionalString(input, "notes") ?? getOptionalString(item, "serving_hint") ?? null });
        }
        if (ambiguous.length) return fail("ambiguous_food", "Some foods are ambiguous. Ask the user to choose a candidate.", { ambiguous_items: ambiguous });
        const { data, error } = await ctx.supabase.from("food_logs").insert(rows).select("*");
        if (error) throw new Error(error.message);
        return ok({ ok: true, saved_items: data ?? [], totals: sumMacros((data ?? []) as Array<Record<string, unknown>>) });
      }

      case "get_food_logs_by_date": {
        const date = cleanDate(input.date);
        const { data, error } = await ctx.supabase.from("food_logs").select("*").eq("user_id", ctx.userId).eq("log_date", date).order("created_at", { ascending: true });
        if (error) throw new Error(error.message);
        return ok({ ok: true, date, logs: data ?? [] });
      }

      case "update_food_log": {
        const patch: Record<string, unknown> = {};
        if (getOptionalString(input, "meal_type")) patch.meal_type = cleanMealType(input.meal_type);
        for (const key of ["quantity", "calories", "protein_g", "carbs_g", "fat_g"]) {
          const value = getOptionalNumber(input, key);
          if (value !== undefined) patch[key] = value;
        }
        if (getOptionalString(input, "notes") !== undefined) patch.notes = getOptionalString(input, "notes") ?? null;
        const { data, error } = await ctx.supabase.from("food_logs").update(patch).eq("id", getString(input, "food_log_id")).eq("user_id", ctx.userId).eq("updated_at", getString(input, "expected_updated_at")).select("*").maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return fail("version_conflict", "This food log changed after it was read. Fetch it again before updating.");
        return ok({ ok: true, log: data });
      }

      case "move_food_log_meal_type": {
        const { data, error } = await ctx.supabase.from("food_logs").update({ meal_type: cleanMealType(input.meal_type) }).eq("id", getString(input, "food_log_id")).eq("user_id", ctx.userId).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, log: data });
      }

      case "delete_food_log": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        const { error } = await ctx.supabase.from("food_logs").delete().eq("id", getString(input, "food_log_id")).eq("user_id", ctx.userId);
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_food_log_id: getString(input, "food_log_id") });
      }

      case "get_today_calories":
        return ok({ ok: true, ...(await caloriesForDate(ctx, cleanDate("today"))) });

      case "get_meal_plan": {
        const { data, error } = await ctx.supabase.from("user_meal_plan_items").select("*").eq("user_id", ctx.userId).gte("plan_date", cleanDate(input.start_date)).lte("plan_date", cleanDate(input.end_date)).order("plan_date", { ascending: true });
        if (error) throw new Error(error.message);
        return ok({ ok: true, items: data ?? [] });
      }

      case "search_custom_exercises": return searchMcpCustomExercises(ctx,input);
      case "create_custom_exercise": return createMcpCustomExercise(ctx,input);
      case "search_exercises": {
        try { return ok({ok:true,...await createWorkoutCatalogResolver(ctx).search(getString(input,"query"),getOptionalString(input,"locale")??"en",Math.min(20,Math.max(1,Math.floor(getOptionalNumber(input,"limit")??10))),getOptionalString(input,"domain"))}); }
        catch(cause) { return fail(cause instanceof WorkoutCatalogResolutionError?cause.code:"exercise_catalog_unavailable",cause instanceof WorkoutCatalogResolutionError?cause.message:"Exercise Library lookup failed. Retry later."); }
      }
      case "create_custom_workout_plan": {
        if(input.phases===undefined)return await saveChatGptPlan(ctx,input);
        try {
          const saved=await createPhasedWorkoutProgram(ctx,input,"chatgpt");
          return ok({ok:true,plan_id:saved.plan_id,phase_count:saved.phase_count,saved_days_count:saved.saved_days_count,saved_exercises_count:saved.saved_exercises_count,mapped_exercises_count:saved.mapped_exercises_count,unmapped_exercises_count:saved.unmapped_exercises_count,planned_sessions_count:saved.planned_sessions_count,scheduled_sessions_count:saved.scheduled_sessions_count,pending_phase_count:saved.pending_phase_count});
        } catch(cause){
          if(cause instanceof ProgramPhaseValidationError)return fail("invalid_argument",cause.message);
          if(cause instanceof WorkoutCatalogResolutionError)return fail(cause.code,cause.message);
          if(cause instanceof ProgramReadbackError)return fail("plan_readback_unverified",cause.message);
          throw cause;
        }
      }
      case "transition_workout_program_phase": {
        if(input.confirm!==true)return fail("confirmation_required","Explicit recovery review and user confirmation are required.");
        const result=await transitionPhasedWorkoutProgram(ctx,input);
        return ok({ok:true,...result});
      }

      case "get_workout_plans": {
        const { data, error } = await ctx.supabase.from("user_workout_plans").select("*").eq("user_id", ctx.userId).order("created_at", { ascending: false });
        if (error) throw new Error(error.message);
        return ok({ ok: true, plans: data ?? [] });
      }

      case "get_workout_plan_by_id":
        return ok({ ok: true, ...(await getFullPlan(ctx, getString(input, "plan_id"),input)) });


      case "create_workout_plan_day": {
        await requirePlan(ctx, getString(input, "plan_id"));
        const { data, error } = await ctx.supabase.from("user_workout_plan_days").insert({ plan_id: getString(input, "plan_id"), day_number: getNumber(input, "day_number"), day_name: getString(input, "day_name"), focus: getOptionalString(input, "focus") ?? null, weekday: getOptionalString(input, "weekday") ?? null, session_duration_minutes: getOptionalNumber(input, "session_duration_minutes") ?? null, notes: getOptionalString(input, "notes") ?? null }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, day: data });
      }

      case "update_workout_plan_day": {
        await requireDay(ctx, getString(input, "plan_day_id"));
        const patch: Record<string, unknown> = {};
        for (const key of ["day_name", "focus", "weekday", "notes"]) if (getOptionalString(input, key) !== undefined) patch[key] = getOptionalString(input, key);
        if (getOptionalNumber(input, "day_number") !== undefined) patch.day_number = getOptionalNumber(input, "day_number");
        if (getOptionalNumber(input, "session_duration_minutes") !== undefined) patch.session_duration_minutes = getOptionalNumber(input, "session_duration_minutes");
        const { data, error } = await ctx.supabase.from("user_workout_plan_days").update(patch).eq("id", getString(input, "plan_day_id")).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, day: data });
      }

      case "delete_workout_plan_day": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        await requireDay(ctx, getString(input, "plan_day_id"));
        const { error } = await ctx.supabase.from("user_workout_plan_days").delete().eq("id", getString(input, "plan_day_id"));
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_plan_day_id: getString(input, "plan_day_id") });
      }

      case "add_exercise_to_plan_day": {
        await requireDay(ctx, getString(input, "plan_day_id"));
        const { data, error } = await ctx.supabase.from("user_workout_plan_exercises").insert(exerciseRow(getString(input, "plan_day_id"), input, getOptionalString(input, "block_type") ?? "strength")).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, exercise: data });
      }

      case "add_warmup_to_plan_day":
      case "add_cardio_to_plan_day":
      case "add_cooldown_to_plan_day": {
        const block = toolName === "add_warmup_to_plan_day" ? "warmup" : toolName === "add_cardio_to_plan_day" ? "cardio" : "cooldown";
        const items = await insertBlock(ctx, getString(input, "plan_day_id"), block, getArray<JsonObject>(input, "items"));
        return ok({ ok: true, inserted_count: items.length, items });
      }


      case "update_plan_exercise": {
        await requireExercise(ctx, getString(input, "plan_exercise_id"));
        const patch = exerciseRow("unused", input, getOptionalString(input, "block_type") ?? "strength") as Record<string, unknown>;
        delete patch.plan_day_id;
        const { data, error } = await ctx.supabase.from("user_workout_plan_exercises").update(patch).eq("id", getString(input, "plan_exercise_id")).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, exercise: data });
      }

      case "delete_plan_exercise": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        await requireExercise(ctx, getString(input, "plan_exercise_id"));
        const { error } = await ctx.supabase.from("user_workout_plan_exercises").delete().eq("id", getString(input, "plan_exercise_id"));
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_plan_exercise_id: getString(input, "plan_exercise_id") });
      }

      case "activate_workout_plan": {
        const planId = getString(input, "plan_id");
        const { data, error } = await ctx.supabase.rpc("activate_workout_plan_atomic", {
          p_user_id: ctx.userId,
          p_plan_id: planId,
          p_schedule_start_date: cleanDate(input.schedule_start_date),
          p_expected_updated_at: getString(input, "expected_updated_at")
        });
        if (error) {
          if (error.code === "40001") return fail("version_conflict", "This workout plan changed after it was read. Fetch it again before activating.");
          throw new Error(error.message);
        }
        return ok({ ok: true, active_plan: data });
      }

      case "delete_workout_plan": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        const planId = getString(input, "plan_id");
        const { error } = await ctx.supabase.rpc("delete_workout_plan_atomic", {
          p_user_id: ctx.userId,
          p_plan_id: planId,
          p_confirmed: true,
          p_schedule_start_date: cleanDate(input.schedule_start_date)
        });
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_plan_id: planId });
      }



      case "get_today_workout": {
        const today = cleanDate("today");
        const { data, error } = await ctx.supabase.from("user_workout_sessions").select("*").eq("user_id", ctx.userId).eq("scheduled_date", today).maybeSingle();
        if (error) throw new Error(error.message);
        return ok({ ok: true, date: today, workout: data ?? null });
      }

      case "start_workout": {
        const scheduledId = getOptionalString(input, "scheduled_session_id");
        if (scheduledId) {
          const { data: scheduled, error: scheduledError } = await ctx.supabase.from("user_workout_sessions").select("id,plan_day_id").eq("id", scheduledId).eq("user_id", ctx.userId).maybeSingle();
          if (scheduledError || !scheduled) throw new Error(scheduledError?.message ?? "Scheduled workout not found.");
          if (!scheduled.plan_day_id) throw new Error("Scheduled workout is not linked to a workout plan day.");
          const { data, error } = await ctx.supabase.rpc("start_or_resume_workout_session_atomic", {
            p_user_id: ctx.userId,
            p_plan_day_id: scheduled.plan_day_id,
            p_scheduled_session_id: scheduled.id
          });
          if (error) throw new Error(error.message);
          return ok({ ok: true, session: (data as { session?: unknown } | null)?.session ?? data });
        }
        const planDayId = getOptionalString(input, "plan_day_id");
        if (planDayId) {
          await requireDay(ctx, planDayId);
          const { data, error } = await ctx.supabase.rpc("start_or_resume_workout_session_atomic", {
            p_user_id: ctx.userId,
            p_plan_day_id: planDayId,
            p_scheduled_session_id: null
          });
          if (error) throw new Error(error.message);
          return ok({ ok: true, session: (data as { session?: unknown } | null)?.session ?? data });
        }
        return fail("missing_required_input", "scheduled_session_id or plan_day_id is required.");
      }

      case "log_exercise_sets": {
        const sessionId = getString(input, "workout_session_id");
        const exerciseName = getString(input, "exercise_name");
        const sets = getArray<JsonObject>(input, "sets");
        await requireWorkoutSession(ctx, sessionId);
        if(!getOptionalString(input,"plan_exercise_id")&&!(Number.isInteger(getOptionalNumber(input,"exercise_order"))&&getNumber(input,"exercise_order")>0)) return fail("missing_exercise_identity","Provide the saved plan_exercise_id or positive exercise_order. Exercise names alone cannot identify performed sets.");
        const rows = sets.map((set) => withPerformedDuration({
          duration_seconds:set.duration_seconds,
          plan_exercise_id: getOptionalString(input, "plan_exercise_id") ?? null,
          exercise_order: getOptionalNumber(input, "exercise_order") ?? null,
          exercise_name: exerciseName,
          set_number: getNumber(set, "set_number", 1),
          weight_kg: getOptionalNumber(set, "weight_kg") ?? null,
          reps: getOptionalNumber(set, "reps") ?? null,
          notes: getOptionalString(set, "notes") ?? null,
          completed_at: new Date().toISOString()
        }));
        const { data, error } = await ctx.supabase.rpc("upsert_workout_set_logs_atomic", {
          p_user_id: ctx.userId,
          p_session_id: sessionId,
          p_logs: rows
        });
        if (error) throw new Error(error.message);
        if(sets.some(set=>set.duration_seconds!==undefined)){
          const metricResult=await ctx.supabase.from("exercise_log_metric_values").select("exercise_log_id,value").eq("user_id",ctx.userId).eq("workout_session_id",sessionId).eq("metric_key","duration_seconds");
          if(metricResult.error)return fail("workout_log_readback_unverified","The workout log may have been saved, but actual duration could not be verified. Read the session before retrying.");
          const values=new Map((metricResult.data??[]).map(row=>[row.exercise_log_id,Number(row.value)]));
          const logs=Array.isArray(data)?data:[];
          const verified=sets.filter(set=>set.duration_seconds!==undefined).every(set=>{
            const match=logs.find(row=>row.set_number===set.set_number&&(typeof input.plan_exercise_id==="string"?row.plan_exercise_id===input.plan_exercise_id:row.exercise_order===input.exercise_order));
            return match&&values.get(match.id)===set.duration_seconds;
          });
          if(!verified)return fail("workout_log_readback_unverified","The workout log may have been saved, but actual duration did not match the stored metric. Review before retrying.");
          return ok({ok:true,logs:logs.map(row=>({...row,...(values.has(row.id)?{duration_seconds:values.get(row.id)}:{})}))});
        }
        return ok({ ok: true, logs: data ?? [] });
      }

      case "complete_workout": {
        const sessionId = getString(input, "workout_session_id");
        await requireWorkoutSession(ctx, sessionId);
        if(getArray<JsonObject>(input,"logs").some(log=>!getOptionalString(log,"plan_exercise_id")&&!(Number.isInteger(getOptionalNumber(log,"exercise_order"))&&getNumber(log,"exercise_order")>0))) return fail("missing_exercise_identity","Each final performed set requires a saved plan_exercise_id or positive exercise_order.");
        const { data, error } = await ctx.supabase.rpc("complete_workout_session_atomic", {
          p_user_id: ctx.userId,
          p_session_id: sessionId,
          p_logs: "logs" in input ? getArray<JsonObject>(input, "logs").map(withPerformedDuration) : null,
          p_duration_minutes: getOptionalNumber(input, "duration_minutes") ?? 0,
          p_notes: getOptionalString(input, "notes") ?? null
        });
        if (error) throw new Error(error.message);
        return ok({ ok: true, session: (data as { session?: unknown } | null)?.session ?? data });
      }

      case "skip_workout": {
        const scheduledId = getOptionalString(input, "scheduled_session_id");
        const performedId = getOptionalString(input, "workout_session_id");
        if (!scheduledId && !performedId) return fail("missing_required_input", "scheduled_session_id or workout_session_id is required.");

        let planDayId: string | null = null;
        if (performedId) {
          const ownedSession = await requireWorkoutSession(ctx, performedId);
          planDayId = typeof ownedSession.plan_day_id === "string" ? ownedSession.plan_day_id : null;
          if (!planDayId) {
            return fail("unsupported_direct_session_skip", "Direct workout sessions cannot be marked skipped through this tool. Cancel or complete the session instead.");
          }
        } else {
          const { data: scheduled, error: scheduledError } = await ctx.supabase
            .from("user_workout_sessions")
            .select("id,plan_day_id")
            .eq("id", scheduledId!)
            .eq("user_id", ctx.userId)
            .maybeSingle();
          if (scheduledError || !scheduled) throw new Error(scheduledError?.message ?? "Scheduled workout not found.");
          planDayId = typeof scheduled.plan_day_id === "string" ? scheduled.plan_day_id : null;
          if (!planDayId) throw new Error("Scheduled workout is not linked to a workout plan day.");
        }

        const { data, error } = await ctx.supabase.rpc("skip_workout_day_atomic", {
          p_user_id: ctx.userId,
          p_plan_day_id: planDayId,
          p_notes: getOptionalString(input, "reason") ?? null,
          p_reason: null,
          p_followup_action: null
        });
        if (error) throw new Error(error.message);
        return ok({ ok: true, session: (data as { session?: unknown } | null)?.session ?? data });
      }

      case "get_personal_records": {
        let request = ctx.supabase.from("current_personal_records").select("*").eq("user_id", ctx.userId).order("record_date", { ascending: false });
        const exercise = getOptionalString(input, "exercise_name");
        if (exercise) request = request.ilike("exercise_name", `%${exercise}%`);
        const { data, error } = await request;
        if (error) throw new Error(error.message);
        return ok({ ok: true, records: data ?? [] });
      }

      case "add_personal_record": {
        const { data, error } = await ctx.supabase.from("personal_records").insert({ user_id: ctx.userId, exercise_name: getString(input, "exercise_name"), record_type: getString(input, "record_type"), weight_kg: getOptionalNumber(input, "weight_kg") ?? null, reps: getOptionalNumber(input, "reps") ?? null, record_date: cleanDate(input.record_date), notes: getOptionalString(input, "notes") ?? null }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, record: data });
      }

      case "update_user_profile":
      case "update_training_goal":
      case "update_body_goal": {
        const patch: Record<string, unknown> = {};
        for (const key of ["full_name", "goal", "gender", "activity_level", "training_level", "body_goal"]) if (getOptionalString(input, key) !== undefined) patch[key] = getOptionalString(input, key);
        for (const key of ["weight_kg", "target_weight_kg", "height_cm", "age"]) if (getOptionalNumber(input, key) !== undefined) patch[key] = key === "age" ? Math.round(getNumber(input, key)) : getOptionalNumber(input, key);
        const { data, error } = await ctx.supabase.from("profiles").update(patch).eq("id", ctx.userId).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, profile: data });
      }

      case "update_calorie_target": {
        const patch: Record<string, unknown> = {};
        for (const key of ["daily_calories", "protein_g", "carbs_g", "fat_g", "water_ml"]) if (getOptionalNumber(input, key) !== undefined) patch[key] = key === "daily_calories" || key === "water_ml" ? Math.round(getNumber(input, key)) : getOptionalNumber(input, key);
        return ok({ ok: true, calorie_target: await upsertTarget(ctx, patch) });
      }

      case "update_water_target":
        return ok({ ok: true, calorie_target: await upsertTarget(ctx, { water_ml: Math.round(getNumber(input, "water_ml")) }) });

      case "add_weight_entry": {
        const { data, error } = await ctx.supabase.from("progress_entries").insert({ user_id: ctx.userId, entry_date: cleanDate(input.date), body_weight_kg: getNumber(input, "weight_kg"), notes: getOptionalString(input, "notes") ?? null }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, entry: data });
      }

      case "add_body_measurement": {
        const allowed = ["waist_cm", "hips_cm", "chest_cm", "neck_cm", "shoulders_cm", "left_arm_cm", "right_arm_cm", "left_thigh_cm", "right_thigh_cm", "glutes_cm", "calves_cm"];
        const payload: Record<string, unknown> = { user_id: ctx.userId, measured_at: cleanDate(input.measured_at) };
        for (const key of allowed) {
          const value = getOptionalNumber(input, key);
          if (value !== undefined) payload[key] = value;
        }
        const { data, error } = await ctx.supabase.from("body_measurements").insert(payload).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, measurement: data });
      }

      case "add_water_log": {
        const date = cleanDate(input.date);
        const amount = Math.round(getNumber(input, "amount_ml"));
        const { data, error } = await ctx.supabase.from("water_logs").insert({ user_id: ctx.userId, log_date: date, amount_ml: amount }).select("*").single();
        if (error) throw new Error(error.message);
        return ok({ ok: true, log: data, logged_ml: await waterLogged(ctx, date) });
      }

      case "get_water_summary": {
        const date = cleanDate(input.date);
        const target = await targets(ctx);
        const logged = await waterLogged(ctx, date);
        const targetMl = target ? num(target.water_ml) : null;
        return ok({ ok: true, date, target_ml: targetMl, logged_ml: logged, remaining_ml: targetMl === null ? null : Math.max(0, targetMl - logged), needs_target_setup: targetMl === null });
      }

      case "delete_water_log": {
        const confirmation = requireConfirmation(input);
        if (confirmation) return ok(confirmation);
        const { error } = await ctx.supabase.from("water_logs").delete().eq("id", getString(input, "water_log_id")).eq("user_id", ctx.userId);
        if (error) throw new Error(error.message);
        return ok({ ok: true, deleted_water_log_id: getString(input, "water_log_id") });
      }

      default:
        return fail("unknown_tool", `Unknown Plaivra MCP tool: ${toolName}`);
    }
  } catch (error) {
    console.error(`Plaivra MCP tool execution failed for ${toolName}:`, error instanceof Error ? error.message : "Unknown error");
    return fail("tool_execution_failed", "Plaivra could not complete this tool. No change should be assumed; retry or review the affected record in Plaivra.");
  }
}
