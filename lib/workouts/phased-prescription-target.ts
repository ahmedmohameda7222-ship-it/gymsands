/** Parse only explicit positive counts or seconds, with a bounded optional per-side target. */
export function parseExplicitPhasedStrengthReps(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const match = /^(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?\s*(seconds?|secs?|s)?(?:\s*(?:each side|per side|\/side))?$/i.exec(text);
  if (!match) return null;
  const min = Number(match[1]), max = Number(match[2] ?? match[1]);
  if (min < 1 || max < min || max > (match[3] ? 86400 : 1000)) return null;
  return { kind: match[3] ? "duration" as const : "repetitions" as const, min, max, label: text };
}

const nonResistanceActivities = new Set(["warmup", "mobility", "cardio", "cooldown", "stretching"]);

/** Only explicit phased/timed metadata excludes an item; legacy unknowns remain visible. */
export function isExplicitNonResistancePrescription(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const raw = value as Record<string, unknown>;
  return nonResistanceActivities.has(String(raw.activity_kind))
    || (typeof raw.duration_seconds === "number" && Number.isFinite(raw.duration_seconds) && raw.duration_seconds > 0)
    || (raw.activity_kind === "strength" && parseExplicitPhasedStrengthReps(raw.reps)?.kind === "duration");
}
