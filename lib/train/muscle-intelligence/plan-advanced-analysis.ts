import { isExplicitNonResistancePrescription } from "@/lib/workouts/phased-prescription-target";
import {
  calculateAdvancedExposure,
  getAdvancedExercisePreview,
  type AdvancedExposureResult,
  type AdvancedMuscleMappingReference
} from "./advanced-exposure";
import {
  resolveReviewedAdvancedMappingIdentity,
  getReviewedAdvancedMappingByExerciseId,isReviewedProviderLinkedExerciseId,
  type ReviewedAdvancedMappingIdentity
} from "./advanced-mapping-registry";

export type PlanMuscleExerciseLike = ReviewedAdvancedMappingIdentity & {
  name?: string | null;
  exercise_name?: string | null;
  sets?: number | null;
  reps?: string | number | null;
  duration_seconds?: number | null;
  activity_kind?: string | null;
  is_global?: boolean | null;
};

export type PlanMuscleDayLike = {
  id?: string | null;
  clientKey?: string | null;
  dayName?: string | null;
  day_name?: string | null;
  exercises: readonly PlanMuscleExerciseLike[];
};

export type LibraryPlanMappings = Readonly<Record<string, AdvancedMuscleMappingReference | null>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function planMappingIdentifier(exercise: PlanMuscleExerciseLike): string | null {
  const identity = exercise.source_workout_id || exercise.sourceWorkoutId || exercise.provider_activity_id
    || exercise.providerActivityId || exercise.workout_id || exercise.workoutId || exercise.canonicalExerciseId
    || (exercise.id && (exercise.is_global === true || resolveReviewedAdvancedMappingIdentity({ id:exercise.id })) ? exercise.id : null);
  return identity && UUID.test(identity) ? identity.toLowerCase() : null;
}

export function planMappingNeedsPublishedLookup(id:string|null):boolean {
  return Boolean(id && (!getReviewedAdvancedMappingByExerciseId(id) || isReviewedProviderLinkedExerciseId(id)));
}

function safeSets(value: number | null | undefined): number {
  return Number.isFinite(value) && Number(value) >= 0 ? Number(value) : 0;
}

function itemId(day: PlanMuscleDayLike, dayIndex: number, exercise: PlanMuscleExerciseLike, exerciseIndex: number): string {
  const dayId = day.id || day.clientKey || `day-${dayIndex + 1}`;
  const exerciseId =
    exercise.canonicalExerciseId ||
    exercise.workoutId ||
    exercise.sourceWorkoutId ||
    exercise.id ||
    `exercise-${exerciseIndex + 1}`;
  return `${dayId}:${exerciseId}:${exerciseIndex + 1}`;
}

export function calculatePlanAdvancedMuscleExposure(input: {
  days: readonly PlanMuscleDayLike[];
  scope: "current_day" | "entire_plan";
  activeDayIndex?: number;
  libraryMappings?: LibraryPlanMappings;
}): AdvancedExposureResult {
  const selectedDays = input.scope === "current_day"
    ? input.days.slice(input.activeDayIndex ?? 0, (input.activeDayIndex ?? 0) + 1)
    : input.days;

  const originalIndex = input.scope === "current_day" ? input.activeDayIndex ?? 0 : 0;
  const items = selectedDays.flatMap((day, localDayIndex) =>
    day.exercises.flatMap((exercise, exerciseIndex) => {
      if(isExplicitNonResistancePrescription(exercise)) return [];
      const identifier = planMappingIdentifier(exercise);
      const hasLibraryAuthority = identifier && input.libraryMappings && (Object.hasOwn(input.libraryMappings,identifier) || planMappingNeedsPublishedLookup(identifier));
      const library = hasLibraryAuthority ? input.libraryMappings![identifier!] : undefined;
      const mapping = hasLibraryAuthority
        ? (library?.targetId === identifier ? library : null)
        : resolveReviewedAdvancedMappingIdentity(exercise)?.reference ?? null;
      return {
        itemId: itemId(day, originalIndex + localDayIndex, exercise, exerciseIndex),
        mapping,
        qualifyingSets: safeSets(exercise.sets),
        displayContext: {
          exerciseName: exercise.name || exercise.exercise_name || undefined,
          dayName: day.dayName || day.day_name || undefined
        }
      };
    })
  );

  return calculateAdvancedExposure({
    scope: input.scope === "current_day" ? "single_session" : "plan_cycle",
    items
  });
}

export function calculateExerciseAdvancedMusclePreview(exercise: PlanMuscleExerciseLike): AdvancedExposureResult | null {
  const mapping = resolveReviewedAdvancedMappingIdentity(exercise);
  return mapping ? getAdvancedExercisePreview(mapping.reference) : null;
}
