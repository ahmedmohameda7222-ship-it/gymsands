"use client";

import { useMemo } from "react";

import { ActiveWorkoutCoreSession } from "@/components/workouts/active-workout/active-workout-core-session";
import type { WorkoutPlanDaySession } from "@/types";

export function WorkoutDayFocusSession({ day, scheduledSessionId }: { day: WorkoutPlanDaySession; scheduledSessionId?: string | null }) {
  const source = useMemo(
    () => ({ kind: "plan-day" as const, day, scheduledSessionId }),
    [day, scheduledSessionId]
  );

  return <ActiveWorkoutCoreSession source={source} />;
}
