import { describe, expect, it } from "vitest";
import type { WorkoutSessionPrescriptionItem } from "@/types";

import { resolveActiveWorkoutExecutionCapability } from "./active-workout-execution-capability";

function prescription(input: {
  metrics?: string[];
  raw?: Record<string, unknown>;
}): WorkoutSessionPrescriptionItem[] {
  return [{
    rawCompatibilityPrescription: input.raw ?? {},
    prescriptionSets: [{
      targets: (input.metrics ?? []).map((metricKey) => ({ metricKey }))
    }]
  }] as unknown as WorkoutSessionPrescriptionItem[];
}

describe("Active Workout execution capability", () => {
  it("A: accepts an explicit structured Strength target", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({
      metrics: ["repetitions", "external_load_kg"]
    }))).toEqual({
      supported: true,
      contract: "strength_reps_weight_v1",
      source: "structured"
    });
  });

  it.each([
    ["B: duration", "duration_seconds"],
    ["C: distance", "distance_meters"],
    ["D: rounds", "rounds"]
  ])("%s structured target fails closed", (_label, metric) => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({ metrics: [metric] })))
      .toEqual({ supported: false, reason: "unsupported_non_strength_contract" });
  });

  it("E: unknown empty semantic prescription cannot silently become Strength", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({ raw: {} })))
      .toEqual({ supported: false, reason: "unknown_execution_contract" });
    expect(resolveActiveWorkoutExecutionCapability(prescription({ raw: { sets: 3, rest_seconds: 90 } })))
      .toEqual({ supported: false, reason: "unknown_execution_contract" });
  });

  it("F: keeps valid legacy Strength compatibility only with affirmative Strength evidence", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({
      raw: { sets: 3, reps: "8-10", rest_seconds: 90, weights: null }
    }))).toEqual({
      supported: true,
      contract: "strength_reps_weight_v1",
      source: "legacy_compatibility"
    });
  });

  it("G: mixed structured Strength and non-Strength semantics fail closed", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({
      metrics: ["repetitions", "distance_meters"]
    }))).toEqual({ supported: false, reason: "unsupported_non_strength_contract" });
  });

  it("also fails closed for mixed legacy Strength and non-Strength fields", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({
      raw: { sets: 3, reps: "8", duration_seconds: 1200 }
    }))).toEqual({ supported: false, reason: "unsupported_non_strength_contract" });
  });

  it("fails closed for unknown structured or compatibility semantics", () => {
    expect(resolveActiveWorkoutExecutionCapability(prescription({ metrics: ["unknown_metric"] })))
      .toEqual({ supported: false, reason: "unsupported_non_strength_contract" });
    expect(resolveActiveWorkoutExecutionCapability(prescription({ raw: { custom_metric: 12 } })))
      .toEqual({ supported: false, reason: "unknown_execution_contract" });
  });
});

it("supports only explicit, duration-only phased timed activity alongside strength",()=>{
 const strength=prescription({metrics:["repetitions"],raw:{activity_kind:"strength"}});
 const timed=prescription({metrics:["duration_seconds"],raw:{activity_kind:"mobility",duration_seconds:60}});
 expect(resolveActiveWorkoutExecutionCapability([...strength,...timed])).toMatchObject({supported:true,contract:"phased_strength_timed_v1"});
 expect(resolveActiveWorkoutExecutionCapability(prescription({metrics:["duration_seconds","distance_meters"],raw:{activity_kind:"cardio"}}))).toMatchObject({supported:false});
});

it("accepts a frozen phased session with structured timed sets and a valid per-side repetition prescription", () => {
  const ordinary = prescription({metrics:["repetitions"],raw:{activity_kind:"strength",reps:"10–12",sets:2}});
  const timed = prescription({metrics:["duration_seconds"],raw:{activity_kind:"warmup",duration_seconds:360,sets:1}});
  const deadBug = prescription({raw:{activity_kind:"strength",reps:"6 each side",sets:2,rest_seconds:45,target_rir:4}});
  expect(resolveActiveWorkoutExecutionCapability([...timed,...ordinary,...deadBug])).toMatchObject({supported:true,contract:"phased_strength_timed_v1"});
});
it("permits explicitly prescribed isometric holds but rejects unrelated free text or conflicting metrics", () => {
  const timed = prescription({metrics:["duration_seconds"],raw:{activity_kind:"warmup",duration_seconds:360,sets:1}});
  const hold = prescription({raw:{activity_kind:"strength",reps:"20–30 sec each side",sets:2,rest_seconds:45,target_rir:4}});
  expect(resolveActiveWorkoutExecutionCapability([...timed,...hold])).toMatchObject({supported:true,contract:"phased_strength_timed_v1"});
  for(const raw of [
    {activity_kind:"strength",reps:"do whatever",sets:2},
    {activity_kind:"strength",reps:"6 each side",sets:2,distance_meters:100},
    {activity_kind:"cardio",reps:"6 each side",sets:2},
    {activity_kind:"strength",reps:"20–10 sec each side",sets:2}
  ]) expect(resolveActiveWorkoutExecutionCapability([...timed,...prescription({raw})])).toMatchObject({supported:false});
});

it("never falls back to the strength-only contract when a phased hold is mixed with unsupported semantics",()=>{
 const strength=prescription({metrics:["repetitions"],raw:{activity_kind:"strength",reps:"10",sets:2}});
 const timedHold=prescription({raw:{activity_kind:"strength",reps:"20–30 sec each side",sets:2}});
 const unknown=prescription({raw:{activity_kind:"strength",reps:"as desired",sets:2}});
 expect(resolveActiveWorkoutExecutionCapability([...strength,...timedHold])).toMatchObject({supported:true,contract:"phased_strength_timed_v1"});
 expect(resolveActiveWorkoutExecutionCapability([...strength,...timedHold,...unknown])).toMatchObject({supported:false});
});
