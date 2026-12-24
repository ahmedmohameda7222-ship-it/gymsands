import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { decodeWorkoutHistoryCursor } from "@/lib/workouts/history/cursor";
import { listWorkoutHistoryKeyset } from "@/services/workouts/history/server-list-reader";

const userId = "11111111-1111-4111-8111-111111111111";
const firstId = "22222222-2222-4222-8222-222222222222";
const secondId = "33333333-3333-4333-8333-333333333333";
const snapshotId = "44444444-4444-4444-8444-444444444444";
const mappingId = "55555555-5555-4555-8555-555555555555";
const secret = "workout-history-keyset-test-secret-at-least-32-characters";

function clientFor(
  rootPages: Array<Record<string, unknown>[]>,
  customizeRows?: (rows: Record<string, Record<string, unknown>[]>) => void,
  beforeRead?: (table: string) => Promise<void>,
  firstPageResponse?: { data: unknown; error: { code: string } | null },
) {
  const calls: Array<{ kind: "rpc" | "table"; name: string; values?: unknown }> = [];
  let pageIndex = 0;
  const selections: Array<{ table: string; fields: string }> = [];
  const rows: Record<string, Record<string, unknown>[]> = {
    workout_sessions: [
      {
        id: firstId,
        user_id: userId,
        scheduled_session_id: null,
        workout_name: "First session",
        workout_day_name: null,
        workout_category: "strength",
        started_at: "2026-08-10T08:00:00.000Z",
        completed_at: "2026-08-10T09:00:00.000Z",
        skipped_at: null,
        cancelled_at: null,
        duration_minutes: 60,
        notes: null,
        status: "completed",
        plan_id: null,
        plan_day_id: null,
        plan_week_id: null,
        plan_session_id: null,
        deleted_at: null,
        derived_record_schema_version: 1,
        derived_record_formula_version: "wh6-v1",
        derived_records_evaluated_at: "2026-08-10T09:01:00.000Z",
      },
      {
        id: secondId,
        user_id: userId,
        scheduled_session_id: null,
        workout_name: "Second session",
        workout_day_name: null,
        workout_category: "strength",
        started_at: "2026-08-09T08:00:00.000Z",
        completed_at: "2026-08-09T09:00:00.000Z",
        skipped_at: null,
        cancelled_at: null,
        duration_minutes: 55,
        notes: null,
        status: "completed",
        plan_id: null,
        plan_day_id: null,
        plan_week_id: null,
        plan_session_id: null,
        deleted_at: null,
      },
    ],
    exercise_logs: [{
      id: "66666666-6666-4666-8666-666666666666",
      workout_session_id: firstId,
      plan_exercise_id: "77777777-7777-4777-8777-777777777777",
      plan_activity_id: null,
      exercise_order: 1,
      exercise_name: "Bench press",
      set_number: 1,
      reps: 10,
      weight_kg: 50,
      completed_at: "2026-08-10T08:30:00.000Z",
      set_type: "working",
      performance_metrics: [
        { metric_key: "repetitions", value: 10, side: "none" },
        { metric_key: "external_load_kg", value: 50, side: "none" },
      ],
      set_details: { set_type: "working", rpe: 8, rir: 2 },
      segments: [],
    }],
    workout_session_muscle_snapshots: [{ id: snapshotId, workout_session_id: firstId, user_id: userId, workload_model_version: "resistance_sets_v1" }],
    workout_session_muscle_snapshot_items: [{
      snapshot_id: snapshotId,
      user_id: userId,
      source_plan_exercise_id: "77777777-7777-4777-8777-777777777777",
      source_plan_activity_id: null,
      activity_name_snapshot: "Bench press",
      actual_name_snapshot: null,
      planned_global_exercise_id: null,
      actual_global_exercise_id: "88888888-8888-4888-8888-888888888888",
      planned_custom_exercise_id: null,
      actual_custom_exercise_id: null,
      planned_provider: null,
      actual_provider: null,
      planned_provider_activity_id: null,
      actual_provider_activity_id: null,
      planned_mapping_set_id: null,
      actual_mapping_set_id: mappingId,
      planned_custom_mapping_entries: null,
      actual_custom_mapping_entries: null,
      performed_total_sets: 1,
    }],
    exercise_muscle_mapping_entries: [{ mapping_set_id: mappingId, muscle_id: "pectoralis_major" }],
    personal_records: [{
      id: "99999999-9999-4999-8999-999999999999",
      exercise_name: "Bench press",
      record_type: "Max weight",
      weight_kg: 50,
      reps: null,
      record_date: "2026-08-10",
      notes: null,
      source_kind: "workout_derived",
      exercise_identity_kind: "global",
      exercise_identity: "global:bench",
      workout_session_id: firstId,
      exercise_log_id: "66666666-6666-4666-8666-666666666666",
      derived_record_type: "highest_load",
      record_value: 50,
      record_unit: "kg",
      comparison_context_key: "resistance:external|side:none|set:working|unit:kg|formula:wh6-v1",
      schema_version: 1,
      formula_version: "wh6-v1",
      achieved_at: "2026-08-10T08:30:00.000Z",
    }],
    user_workout_sessions: [],
    user_workout_plans: [],
  };
  customizeRows?.(rows);

  const client = {
    rpc: vi.fn(async (name: string, parameters: Record<string, unknown>) => {
      calls.push({ kind: "rpc", name, values: parameters });
      const summary = {
        eligible_workout_count: 2,
        trusted_duration_minutes: 115,
        completed_set_count: 2,
        reliable_volume: null,
        verified_record_count: null,
      };
      if (name === "get_workout_history_period_context_v2") {
        return { data: [summary], error: null };
      }
      if (name === "get_workout_history_first_page_v1") {
        if (firstPageResponse) return firstPageResponse;
        const roots = rootPages[Math.min(pageIndex, rootPages.length - 1)] ?? [];
        pageIndex += 1;
        return { data: { roots, summary }, error: null };
      }
      if (name === "get_workout_history_pr_projection_inputs_v1") {
        return { data: rows.personal_records, error: null };
      }
      const data = rootPages[Math.min(pageIndex, rootPages.length - 1)] ?? [];
      pageIndex += 1;
      return { data, error: null };
    }),
    from: vi.fn((table: string) => {
      const filters = new Map<string, unknown[]>();
      const equalities = new Map<string, unknown>();
      const builder: Record<string, unknown> = {};
      let selection = "";
      builder.select = vi.fn((fields: string) => {
        selection = fields;
        selections.push({ table, fields });
        return builder;
      });
      builder.eq = vi.fn((field: string, value: unknown) => {
        equalities.set(field, value);
        return builder;
      });
      builder.in = vi.fn((field: string, values: unknown[]) => {
        filters.set(field, values);
        calls.push({ kind: "table", name: table, values: { field, values } });
        return builder;
      });
      builder.order = vi.fn(() => builder);
      builder.range = vi.fn(async () => ({ data: rows[table] ?? [], error: null }));
      builder.then = (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown,
      ) => {
        const selected = (rows[table] ?? []).filter((row) =>
          [...equalities].every(([field, value]) => row[field] === value)
          && [...filters].every(([field, values]) => values.includes(row[field])));
        // Model the catalog-backed composite owner foreign key used by the
        // PostgREST nested selection, while keeping row ownership in fixtures.
        const data = table === "workout_session_muscle_snapshots"
          && selection.includes("items:workout_session_muscle_snapshot_items!workout_session_muscle_snapshot_items_owner_fk(")
          ? selected.map((snapshot) => ({
              ...snapshot,
              items: rows.workout_session_muscle_snapshot_items!.filter((item) =>
                item.snapshot_id === snapshot.id && item.user_id === snapshot.user_id),
            }))
          : selected;
        return Promise.resolve(beforeRead?.(table)).then(() => ({ data, error: null })).then(resolve, reject);
      };
      return builder;
    }),
  };
  return { client: client as unknown as SupabaseClient, calls, selections };
}

function root(id: string, effectiveAt: string, durationMinutes: number) {
  return {
    source_kind: "performed",
    root_id: id,
    activity_id: id,
    effective_at: effectiveAt,
    duration_minutes: durationMinutes,
    lifecycle: "completed",
    completed_set_count: 1,
    structured_metric_count: 2,
    actual_snapshot_count: 1,
    planned_set_count: 1,
  };
}

describe("Workout History keyset list reader", () => {
  it("loads child graphs only for the emitted root page", async () => {
    const first = root(firstId, "2026-08-10T09:00:00.000Z", 60);
    const second = root(secondId, "2026-08-09T09:00:00.000Z", 55);
    const { client, calls } = clientFor([[first, second]]);
    const response = await listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
    }, secret);

    expect(response.items).toHaveLength(1);
    expect(response.items[0]).toMatchObject({
      canonicalSessionId: firstId,
      reliableVolume: 500,
      completedSetCount: 1,
      muscleIds: ["pectoralis_major"],
      verifiedRecordCount: 1,
    });
    expect(response.summary).toEqual({
      eligibleWorkoutCount: 2,
      trustedDurationMinutes: 115,
      completedSetCount: 2,
      reliableVolume: null,
      verifiedRecordCount: null,
    });
    expect(response.nextCursor).not.toBeNull();
    const childCalls = calls.filter((call) => call.kind === "table");
    expect(childCalls.some((call) => JSON.stringify(call.values).includes(secondId))).toBe(false);
    expect(childCalls.some((call) => JSON.stringify(call.values).includes(firstId))).toBe(true);
  });

  it("loads first-page roots and period context in one request, preserving an empty page summary", async () => {
    const { client, calls } = clientFor([[]]);
    const response = await listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      sort: "longest_duration",
    }, secret);
    expect(response.items).toEqual([]);
    expect(response.summary).toEqual({
      eligibleWorkoutCount: 2,
      trustedDurationMinutes: 115,
      completedSetCount: 2,
      reliableVolume: null,
      verifiedRecordCount: null,
    });
    expect(response.nextCursor).toBeNull();
    expect(calls.map((call) => call.name)).toEqual(["get_workout_history_first_page_v1"]);
    expect(calls[0]?.values).toMatchObject({ p_sort: "longest_duration", p_limit: 2 });
  });

  it("retains the old read contract only while the additive RPC is absent", async () => {
    const { client, calls } = clientFor([[]], undefined, undefined, {
      data: null, error: { code: "PGRST202" },
    });
    const response = await listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
    }, secret);
    expect(response.items).toEqual([]);
    expect(response.summary?.eligibleWorkoutCount).toBe(2);
    expect(calls.map((call) => call.name)).toEqual([
      "get_workout_history_first_page_v1",
      "get_workout_history_root_page_v1",
      "get_workout_history_period_context_v2",
    ]);
  });

  it.each([
    { data: null, error: { code: "42501" } },
    { data: null, error: { code: "57014" } },
    { data: { roots: [] }, error: null },
    { data: { roots: [], summary: {} }, error: null },
  ])("fails closed on a denied, failed or malformed bundle instead of retrying another read path (%j)", async (result) => {
    const { client, calls } = clientFor([[]], undefined, undefined, result);
    await expect(listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
    }, secret)).rejects.toMatchObject({ code: "history_read_failed", status: 503 });
    expect(calls.map((call) => call.name)).toEqual(["get_workout_history_first_page_v1"]);
  });

  it("starts metadata reads for authorized page roots without waiting for session rows", async () => {
    const first = root(firstId, "2026-08-10T09:00:00.000Z", 60);
    const second = root(secondId, "2026-08-09T09:00:00.000Z", 55);
    let release!: () => void;
    const slowSessionRead = new Promise<void>((resolve) => { release = resolve; });
    const { client, calls } = clientFor(
      [[first, second]],
      undefined,
      async (table) => { if (table === "workout_sessions") await slowSessionRead; },
    );
    const pending = listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
    }, secret);
    try {
      await vi.waitFor(() => {
        expect(calls.some((call) => call.name === "workout_sessions")).toBe(true);
        const logs = calls.find((call) => call.name === "exercise_logs");
        expect(logs?.values).toEqual({ field: "workout_session_id", values: [firstId] });
      }, { timeout: 500 });
    } finally {
      release();
      await pending;
    }
  });

  it("reads owner-linked snapshot items with their parent instead of an additional request", async () => {
    const first = root(firstId, "2026-08-10T09:00:00.000Z", 60);
    const { client, calls, selections } = clientFor([[first]]);
    const response = await listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
    }, secret);
    expect(response.items[0]?.muscleIds).toEqual(["pectoralis_major"]);
    expect(selections.find((selection) => selection.table === "workout_session_muscle_snapshots")?.fields)
      .toContain("items:workout_session_muscle_snapshot_items!workout_session_muscle_snapshot_items_owner_fk(");
    expect(calls.some((call) => call.name === "workout_session_muscle_snapshot_items")).toBe(false);
  });

  it("passes the signed cursor boundary into the database page RPC", async () => {
    const first = root(firstId, "2026-08-10T09:00:00.000Z", 60);
    const second = root(secondId, "2026-08-09T09:00:00.000Z", 55);
    const initial = clientFor([[first, second]]);
    const pageOne = await listWorkoutHistoryKeyset(initial.client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
    }, secret);
    const cursor = decodeWorkoutHistoryCursor(pageOne.nextCursor!, secret);

    const next = clientFor([[second]]);
    const cursorPage = await listWorkoutHistoryKeyset(next.client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
      cursor: pageOne.nextCursor!,
    }, secret);
    const pageRpc = next.calls.find((call) =>
      call.kind === "rpc" && call.name === "get_workout_history_root_page_v1");
    expect(pageRpc?.values).toMatchObject({
      p_cursor_effective_at: cursor.effectiveAt,
      p_cursor_activity_id: cursor.activityId,
      p_cursor_duration_minutes: cursor.durationMinutes,
      p_limit: 2,
    });
    expect(cursorPage.summary).toBeUndefined();
    expect(next.calls.some((call) => call.kind === "rpc" && call.name === "get_workout_history_period_context_v2")).toBe(false);
  });

  it("uses authoritative non-strength semantics for list summaries despite populated legacy strength columns", async () => {
    const first = root(firstId, "2026-08-10T09:00:00.000Z", 60);
    const { client } = clientFor([[first]], (rows) => {
      rows.workout_session_muscle_snapshots![0]!.workload_model_version = "endurance_distance_v1";
      rows.exercise_logs![0]!.performance_metrics = [
        { metric_key: "distance_meters", value: 5000, side: "none" },
        { metric_key: "future_unknown_metric", value: 17, side: "none" },
      ];
    });
    const response = await listWorkoutHistoryKeyset(client, userId, {
      from: "2026-08-01T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
      timezone: "UTC",
      limit: 1,
      statuses: ["completed"],
      sort: "newest",
    }, secret);

    expect(response.items[0]).toMatchObject({
      resultKind: "semantic_metrics",
      capabilities: {
        showPerformedSets: false,
        showMuscleAnalysis: false,
        repeatWorkout: false,
        correctSession: false,
      },
    });
    expect(response.items[0]?.resultFacts).toEqual([
      expect.objectContaining({ metricKey: "distance_meters", value: 5000 }),
    ]);
  });
});
