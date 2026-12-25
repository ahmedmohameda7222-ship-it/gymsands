import type { WorkoutSessionPrescriptionItem } from "@/types";

export type ActiveWorkoutExecutionCapability =
  | { supported: true; contract: "strength_reps_weight_v1" | "phased_strength_timed_v1"; source: "structured" | "legacy_compatibility" }
  | { supported: false; reason: "unsupported_non_strength_contract" | "unknown_execution_contract" };

const strengthMetrics = new Set([
  "repetitions",
  "external_load_kg",
  "bodyweight_kg",
  "assistance_load_kg"
]);

const legacyNeutralKeys = new Set([
  "sets",
  "rest_seconds",
  "restSeconds",
  "target_rir",
  "activity_kind"
]);

const legacyStrengthKeys = new Set([
  "reps",
  "repetitions",
  "weights",
  "external_load_kg",
  "externalLoadKg",
  "bodyweight_kg",
  "bodyweightKg",
  "assistance_load_kg",
  "assistanceLoadKg"
]);

const legacyNonStrengthKeys = new Set([
  "duration_seconds",
  "durationSeconds",
  "distance_meters",
  "distanceMeters",
  "rounds"
]);

function hasMeaningfulLegacyStrengthValue(value: unknown) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return true;
}

// Frozen snapshots may intentionally retain a textual per-side target while
// their older normalizer emits no metric targets. Only explicit strength
// prescriptions with a narrowly recognized target grammar are recoverable.
export function explicitPhasedStrengthTarget(item: WorkoutSessionPrescriptionItem, set: { targets: readonly unknown[] } | null | undefined) {
  const raw = item.rawCompatibilityPrescription ?? {};
  if (!set || set.targets.length || raw.activity_kind !== "strength" ||
      Object.keys(raw).some(key => !legacyNeutralKeys.has(key) && !legacyStrengthKeys.has(key))) return null;
  if (typeof raw.reps !== "string") return null;
  const text = raw.reps.trim();
  const match = /^(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?\s*(seconds?|secs?|s)?(?:\s*(?:each side|per side|\/side))?$/i.exec(text);
  if (!match) return null;
  if (match[3] && Object.keys(raw).some(key => legacyStrengthKeys.has(key) && key !== "reps" && raw[key] != null)) return null;
  const min = Number(match[1]), max = Number(match[2] ?? match[1]);
  if (min < 1 || max < min || max > (match[3] ? 86400 : 1000)) return null;
  return { kind: match[3] ? "duration" as const : "repetitions" as const, min, max, label: text };
}

export function resolveActiveWorkoutExecutionCapability(
  prescription: readonly WorkoutSessionPrescriptionItem[]
): ActiveWorkoutExecutionCapability {
  const structured = prescription.flatMap((item) =>
    item.prescriptionSets.flatMap((set) => set.targets.map((target) => target.metricKey))
  );

  // Only explicitly phased duration-only sets get timed execution. Unknown, mixed
  // metrics within one set, distance, and rounds remain fail-closed.
  const phasedTimed = prescription.some(item=>item.prescriptionSets.some(set=>set.targets.some(target=>target.metricKey==="duration_seconds") || explicitPhasedStrengthTarget(item,set)?.kind==="duration"))
    && prescription.every(item=>item.prescriptionSets.length>0&&item.prescriptionSets.every(set=>{
      const keys=set.targets.map(t=>t.metricKey);
      if(keys.includes("duration_seconds"))return keys.length===1&&["warmup","mobility","strength","cardio","cooldown","stretching"].includes(String(item.rawCompatibilityPrescription.activity_kind));
      return keys.length>0 ? keys.every(key=>strengthMetrics.has(key)) : explicitPhasedStrengthTarget(item,set)!==null;
    }));
  if(phasedTimed)return {supported:true,contract:"phased_strength_timed_v1",source:"structured"};
  if (structured.length > 0) {
    if (structured.some((key) => !strengthMetrics.has(key))) {
      return { supported: false, reason: "unsupported_non_strength_contract" };
    }
    return { supported: true, contract: "strength_reps_weight_v1", source: "structured" };
  }

  let hasAffirmativeLegacyStrengthEvidence = false;
  for (const item of prescription) {
    const raw = item.rawCompatibilityPrescription ?? {};
    const keys = Object.keys(raw);

    if (keys.some((key) => legacyNonStrengthKeys.has(key))) {
      return { supported: false, reason: "unsupported_non_strength_contract" };
    }

    // Unknown compatibility fields are not evidence of Strength execution. Fail
    // closed instead of inferring execution capability from route/catalog context.
    if (keys.some((key) => !legacyNeutralKeys.has(key) && !legacyStrengthKeys.has(key))) {
      return { supported: false, reason: "unknown_execution_contract" };
    }

    if (keys.some((key) => legacyStrengthKeys.has(key) && hasMeaningfulLegacyStrengthValue(raw[key]))) {
      hasAffirmativeLegacyStrengthEvidence = true;
    }
  }

  if (hasAffirmativeLegacyStrengthEvidence) {
    return { supported: true, contract: "strength_reps_weight_v1", source: "legacy_compatibility" };
  }

  return { supported: false, reason: "unknown_execution_contract" };
}
