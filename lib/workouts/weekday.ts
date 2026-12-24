import type { Weekday } from "@/types";

export const WORKOUT_WEEKDAYS: readonly Weekday[] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Accept the public English weekday names case-insensitively; persist the DB's canonical title case. */
export function normalizeWorkoutWeekday(value: unknown): Weekday | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return WORKOUT_WEEKDAYS.find(day => day.toLowerCase() === normalized) ?? null;
}
