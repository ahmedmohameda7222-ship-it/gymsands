import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserWorkoutPlan, Workout, WorkoutPlanDaySession, WorkoutSession } from "@/types";
import type { WorkoutSetLogInput } from "@/services/database/workout-sessions";

const userId = "11111111-1111-4111-8111-111111111111";
const planId = "22222222-2222-4222-8222-222222222222";
const dayId = "33333333-3333-4333-8333-333333333333";
const exerciseId = "44444444-4444-4444-8444-444444444444";
const sessionId = "55555555-5555-4555-8555-555555555555";
const scheduledId = "77777777-7777-4777-8777-777777777777";
const verifiedRecordToken = "verified-record-test-access-token";

const { state, supabase, verifiedRecordFetch } = vi.hoisted(() => {
  const state: {
    rpcData: Record<string, unknown>;
    rpcError: Record<string, { message: string } | undefined>;
    singleData: unknown;
    singleDataByTable: Record<string, unknown>;
    singleErrorByTable: Record<string, { message: string }>;
    orderData: unknown[];
  } = { rpcData: {}, rpcError: {}, singleData: null, singleDataByTable: {}, singleErrorByTable: {}, orderData: [] };

  function from(table: string) {
    let insertedPayload: unknown;
    const builder = {
      select() { return builder; },
      eq() { return builder; },
      limit() { return builder; },
      maybeSingle: vi.fn(async () => ({
        data: Object.prototype.hasOwnProperty.call(state.singleDataByTable, table) ? state.singleDataByTable[table] : state.singleData,
        error: state.singleErrorByTable[table] ?? null
      })),
      single: vi.fn(async () => ({ data: state.singleData ?? insertedPayload, error: null })),
      order: vi.fn(async () => ({ data: state.orderData, error: null })),
      insert: vi.fn((payload: unknown) => { insertedPayload = payload; return builder; }),
      update: vi.fn(() => builder),
      delete: vi.fn(() => builder),
      in: vi.fn(() => builder),
      or: vi.fn(() => builder)
    };
    return builder;
  }

  const supabase = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: userId } }, error: null })),
      getSession: vi.fn(async () => ({
        data: { session: { access_token: "verified-record-test-access-token" } },
        error: null,
      })),
    },
    from: vi.fn(from),
    rpc: vi.fn(async (name: string) => ({
      data: state.rpcData[name] ?? null,
      error: state.rpcError[name] ?? null
    }))
  };
  return {
    state,
    supabase,
    verifiedRecordFetch: vi.fn(async () => new Response(JSON.stringify({ status: "current" }), { status: 200 }))
  };
});

vi.mock("@/lib/supabase/client", () => ({ supabase }));

const workout: Workout = {
  id: "66666666-6666-4666-8666-666666666666",
  plan_exercise_id: exerciseId,
  name: "Bench press",
  category: "Strength",
  target_muscle: "Chest",
  equipment: "Barbell",
  difficulty: "Beginner",
  sets: 3,
  reps: "8-10",
  rest_seconds: 90,
  instructions: "Use controlled form.",
  notes: null,
  is_global: true
};

const plan: UserWorkoutPlan = {
  id: planId,
  user_id: userId,
  name: "Strength plan",
  is_active: true,
  source: "manual",
  created_at: "2026-07-13T08:00:00.000Z",
  updated_at: "2026-07-13T08:00:00.000Z",
  days: [{
    id: dayId,
    plan_id: planId,
    day_number: 1,
    day_name: "Push",
    weekday: "Monday",
    notes: null,
    exercises: [{
      id: exerciseId,
      plan_day_id: dayId,
      workout_id: null,
      source_workout_id: workout.id,
      exercise_name: workout.name,
      category: workout.category,
      target_muscle: workout.target_muscle,
      equipment: workout.equipment,
      sets: workout.sets ?? null,
      reps: workout.reps ?? null,
      rest_seconds: workout.rest_seconds ?? null,
      sort_order: 1,
      notes: null
    }]
  }]
};

beforeEach(() => {
  state.rpcData = {};
  state.rpcError = {};
  state.singleData = null;
  state.singleDataByTable = {};
  state.singleErrorByTable = {};
  state.orderData = [];
  vi.clearAllMocks();
  verifiedRecordFetch.mockResolvedValue(new Response(JSON.stringify({ status: "current" }), { status: 200 }));
  vi.stubGlobal("fetch", verifiedRecordFetch);
});

describe("atomic workout plan browser persistence", () => {
  it("creates and activates plans through their atomic RPCs", async () => {
    state.rpcData.create_workout_plan_atomic = { id: planId };
    const { createUserWorkoutPlan, setDefaultUserWorkoutPlan } = await import("@/services/database/workout-plans");

    await expect(createUserWorkoutPlan({ userId, planName: " Strength plan ", startDate: "2026-07-13", days: [{ dayName: "Push", weekday: "Monday", exercises: [{ ...workout, muscle_category: "Upper Body" }] }] }))
      .resolves.toEqual({ id: planId });
    await setDefaultUserWorkoutPlan(userId, planId, "2026-07-13");

    expect(supabase.rpc).toHaveBeenCalledWith("create_workout_plan_atomic", expect.objectContaining({
      p_user_id: userId,
      p_activate: true,
      p_schedule_start_date: "2026-07-13",
      p_plan: expect.objectContaining({
        name: "Strength plan",
        days: [expect.objectContaining({ exercises: [expect.objectContaining({ exercise_name: "Bench press", target_muscle: "Chest" })] })]
      })
    }));
    expect(supabase.rpc).toHaveBeenCalledWith("activate_workout_plan_atomic", {
      p_user_id: userId,
      p_plan_id: planId,
      p_schedule_start_date: "2026-07-13",
      p_expected_updated_at: null
    });
  });

  it("saves a day with stable exercise identity through one RPC", async () => {
    const { updateUserWorkoutPlanDay } = await import("@/services/database/workout-plans");
    await updateUserWorkoutPlanDay(dayId, { dayName: " Push ", weekday: "Monday", notes: "Focus", exercises: [{ ...workout, muscle_category: "Upper Body" }] }, "2026-07-13");
    expect(supabase.rpc).toHaveBeenCalledOnce();
    expect(supabase.rpc).toHaveBeenCalledWith("save_workout_plan_day_atomic", {
      p_user_id: userId,
      p_day_id: dayId,
      p_day: expect.objectContaining({
        day_name: "Push",
        exercises: [expect.objectContaining({ id: exerciseId, exercise_name: "Bench press", target_muscle: "Chest" })]
      }),
      p_schedule_start_date: "2026-07-13",
      p_expected_updated_at: null,
      p_rebuild_schedule: true
    });
  });

  it("preserves a catalog primary muscle instead of replacing it with the body region", async () => {
    const { updateLoadedWorkoutPlanDay } = await import("@/services/database/workout-plan-loader");
    await updateLoadedWorkoutPlanDay(dayId, {
      dayName: "Push",
      weekday: "Monday",
      exercises: [{
        ...workout,
        plan_exercise_id: undefined,
        target_muscle: "Pectoralis Major",
        muscle_category: "Upper Body"
      }]
    }, "2026-07-13");

    expect(supabase.rpc).toHaveBeenCalledWith("save_workout_plan_day_atomic", expect.objectContaining({
      p_day: expect.objectContaining({
        exercises: [expect.objectContaining({ target_muscle: "Pectoralis Major" })]
      })
    }));
  });

  it("routes full save, duplicate, archive, and delete through atomic RPCs", async () => {
    state.rpcData.duplicate_workout_plan_atomic = { id: "77777777-7777-4777-8777-777777777777" };
    const { archiveWorkoutPlan, deleteWorkoutPlan, duplicateWorkoutPlan, saveWorkoutPlan } = await import("@/services/database/workout-plan-loader");
    await saveWorkoutPlan(userId, planId, plan, plan.updated_at, "2026-07-13");
    await expect(duplicateWorkoutPlan(userId, planId)).resolves.toBe("77777777-7777-4777-8777-777777777777");
    await archiveWorkoutPlan(userId, planId, "2026-07-13");
    await deleteWorkoutPlan(userId, planId, "2026-07-13");

    expect(supabase.rpc).toHaveBeenCalledWith("save_workout_plan_atomic", expect.objectContaining({
      p_plan_id: planId,
      p_expected_updated_at: plan.updated_at,
      p_schedule_start_date: "2026-07-13",
      p_plan: expect.objectContaining({ days: [expect.objectContaining({ id: dayId })] })
    }));
    expect(supabase.rpc).toHaveBeenCalledWith("duplicate_workout_plan_atomic", { p_user_id: userId, p_plan_id: planId });
    expect(supabase.rpc).toHaveBeenCalledWith("archive_workout_plan_atomic", {
      p_user_id: userId,
      p_plan_id: planId,
      p_reason: "Archived by user",
      p_schedule_start_date: "2026-07-13"
    });
    expect(supabase.rpc).toHaveBeenCalledWith("delete_workout_plan_atomic", {
      p_user_id: userId,
      p_plan_id: planId,
      p_confirmed: true,
      p_schedule_start_date: "2026-07-13"
    });
  });

  it("filters archived days and exercises without replacing active IDs", async () => {
    state.orderData = [{
      ...plan,
      user_workout_plan_days: [{
        ...plan.days[0],
        user_workout_plan_exercises: [
          { ...plan.days[0].exercises[0], archived_at: null },
          { ...plan.days[0].exercises[0], id: "88888888-8888-4888-8888-888888888888", archived_at: "2026-07-13T09:00:00.000Z" }
        ]
      }, {
        ...plan.days[0],
        id: "99999999-9999-4999-8999-999999999999",
        archived_at: "2026-07-13T09:00:00.000Z"
      }]
    }];
    const { getAllUserWorkoutPlans } = await import("@/services/database/workout-plan-loader");
    const [loaded] = await getAllUserWorkoutPlans(userId);
    expect(loaded.days).toHaveLength(1);
    expect(loaded.days[0].id).toBe(dayId);
    expect(loaded.days[0].exercises.map((exercise) => exercise.id)).toEqual([exerciseId]);
  });
});

describe("atomic plan-day workout sessions", () => {
  const session: WorkoutSession = {
    id: sessionId,
    user_id: userId,
    workout_id: null,
    plan_id: planId,
    plan_day_id: dayId,
    workout_name: "Push - Monday",
    started_at: "2026-07-13T10:00:00.000Z",
    completed_at: null,
    duration_minutes: null,
    notes: null,
    status: "started"
  };
  const day = { ...plan.days[0], plan: { id: planId, user_id: userId, name: plan.name, is_active: true } } as WorkoutPlanDaySession;

  it("starts a new plan day using today's occurrence with one RPC", async () => {
    state.singleDataByTable.workout_sessions = null;
    state.singleDataByTable.user_workout_sessions = { id: scheduledId };
    state.rpcData.start_or_resume_workout_session_atomic = { session, resumed: false };
    const { getOrStartWorkoutDaySession } = await import("@/services/database/workout-sessions");
    await expect(getOrStartWorkoutDaySession(userId, day)).resolves.toMatchObject({ id: sessionId });
    expect(supabase.rpc).toHaveBeenCalledWith("start_or_resume_workout_session_atomic", {
      p_user_id: userId,
      p_plan_day_id: dayId,
      p_scheduled_session_id: scheduledId
    });
  });

  it("resumes the original scheduled occurrence after midnight, even with no occurrence today", async () => {
    state.singleDataByTable.workout_sessions = { scheduled_session_id: scheduledId };
    state.singleDataByTable.user_workout_sessions = null;
    state.rpcData.start_or_resume_workout_session_atomic = {
      session: { ...session, scheduled_session_id: scheduledId }, resumed: true
    };
    const { getOrStartWorkoutDaySession } = await import("@/services/database/workout-sessions");
    await expect(getOrStartWorkoutDaySession(userId, day)).resolves.toMatchObject({ id: sessionId, scheduled_session_id: scheduledId });
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("start_or_resume_workout_session_atomic", {
      p_user_id: userId,
      p_plan_day_id: dayId,
      p_scheduled_session_id: scheduledId
    });
    expect(supabase.from).not.toHaveBeenCalledWith("user_workout_sessions");
  });

  it("passes the explicitly selected occurrence to the atomic start operation", async () => {
    state.singleDataByTable.workout_sessions = null;
    state.rpcData.start_or_resume_workout_session_atomic = { session, resumed: false };
    const { getOrStartWorkoutDaySession } = await import("@/services/database/workout-sessions");
    await expect(getOrStartWorkoutDaySession(userId, day, scheduledId)).resolves.toMatchObject({ id: sessionId });
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("start_or_resume_workout_session_atomic", {
      p_user_id: userId, p_plan_day_id: dayId, p_scheduled_session_id: scheduledId
    });
    expect(supabase.from).not.toHaveBeenCalledWith("user_workout_sessions");
  });

  it("does not replace yesterday's active scheduled occurrence with today's occurrence", async () => {
    const todaysScheduleId = "99999999-9999-4999-8999-999999999999";
    state.singleDataByTable.workout_sessions = { scheduled_session_id: scheduledId };
    state.singleDataByTable.user_workout_sessions = { id: todaysScheduleId };
    state.rpcData.start_or_resume_workout_session_atomic = { session, resumed: true };
    const { getOrStartWorkoutDaySession } = await import("@/services/database/workout-sessions");
    await getOrStartWorkoutDaySession(userId, day);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("start_or_resume_workout_session_atomic", {
      p_user_id: userId, p_plan_day_id: dayId, p_scheduled_session_id: scheduledId
    });
  });

  it("does not start a new occurrence if the active session lookup failed", async () => {
    state.singleErrorByTable.workout_sessions = { message: "read failed" };
    const { getOrStartWorkoutDaySession } = await import("@/services/database/workout-sessions");
    await expect(getOrStartWorkoutDaySession(userId, day)).rejects.toMatchObject({ message: "read failed" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("serializes final logs and performs one authenticated, non-blocking record refresh", async () => {
    state.singleData = session;
    state.rpcData.complete_workout_session_atomic = {
      session: { ...session, status: "completed" },
      logs: [{ exercise_name: "Single-arm row", reps: null, weight_kg: null }]
    };
    verifiedRecordFetch.mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    const { completeWorkoutSession } = await import("@/services/database/workout-sessions");
    const capturedAt = "2026-07-13T10:30:00.000Z";
    const finalLogs: WorkoutSetLogInput[] = [{
      planExerciseId: exerciseId,
      exerciseOrder: 1,
      exerciseName: "Single-arm row",
      setNumber: 1,
      reps: null,
      weightKg: null,
      completedAt: capturedAt,
      metricSource: "manual",
      metricSourceProvider: "plaivra",
      metricSourceVersion: "aw3a-final-qaqc",
      performanceMetrics: [
        { metricKey: "duration_seconds", value: 95, capturedAt },
        { metricKey: "distance_meters", value: 500, capturedAt },
        { metricKey: "repetitions", side: "left", value: 8, capturedAt },
        { metricKey: "repetitions", side: "right", value: 7, capturedAt },
        { metricKey: "external_load_kg", side: "left", value: 22.5, capturedAt },
        { metricKey: "external_load_kg", side: "right", value: 20, capturedAt }
      ]
    }];

    expect(verifiedRecordFetch).not.toHaveBeenCalled();
    await expect(completeWorkoutSession(sessionId, "Done", 42, finalLogs)).resolves.toBe(true);

    expect(supabase.rpc).toHaveBeenCalledOnce();
    expect(supabase.rpc).toHaveBeenCalledWith("complete_workout_session_atomic", {
      p_user_id: userId,
      p_session_id: sessionId,
      p_logs: [{
        plan_exercise_id: exerciseId,
        exercise_order: 1,
        exercise_name: "Single-arm row",
        exercise_category: null,
        planned_sets: null,
        planned_reps: null,
        planned_rest_seconds: null,
        set_number: 1,
        reps: null,
        weight_kg: null,
        completed_at: capturedAt,
        metric_source: "manual",
        metric_source_provider: "plaivra",
        metric_source_version: "aw3a-final-qaqc",
        performance_metrics: [
          { metric_key: "duration_seconds", metric_version: 1, value: 95, side: "none", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt },
          { metric_key: "distance_meters", metric_version: 1, value: 500, side: "none", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt },
          { metric_key: "repetitions", metric_version: 1, value: 8, side: "left", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt },
          { metric_key: "repetitions", metric_version: 1, value: 7, side: "right", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt },
          { metric_key: "external_load_kg", metric_version: 1, value: 22.5, side: "left", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt },
          { metric_key: "external_load_kg", metric_version: 1, value: 20, side: "right", source: "manual", source_provider: "plaivra", source_version: "aw3a-final-qaqc", captured_at: capturedAt }
        ]
      }],
      p_duration_minutes: 42,
      p_notes: "Done"
    });
    await vi.waitFor(() => {
      expect(verifiedRecordFetch).toHaveBeenCalledTimes(1);
    });
    expect(supabase.auth.getSession).toHaveBeenCalledTimes(1);
    expect(verifiedRecordFetch).toHaveBeenCalledWith(
      `/api/workouts/history/${sessionId}/verified-records`,
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        headers: expect.objectContaining({
          Authorization: `Bearer ${verifiedRecordToken}`,
        }),
      }),
    );
  });

  it("keeps standalone workout start on the canonical direct RPC path", async () => {
    const directSession = { ...session, plan_id: null, plan_day_id: null, workout_id: workout.id, workout_name: workout.name };
    state.rpcData.start_or_resume_direct_workout_session_atomic = { session: directSession, resumed: false };
    const { startWorkoutSession } = await import("@/services/database/workout-sessions");
    await expect(startWorkoutSession(userId, workout)).resolves.toMatchObject({ id: sessionId });
    expect(supabase.rpc).toHaveBeenCalledWith("start_or_resume_direct_workout_session_atomic", expect.objectContaining({
      p_user_id: userId,
      p_target_type: "global_exercise",
      p_identity: workout.id,
      p_candidate_session_id: null
    }));
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
