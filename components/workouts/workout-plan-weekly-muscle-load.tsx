"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { programDaysForDate } from "@/lib/workouts/program-phases";
import { todayIso } from "@/lib/date-utils";
import { useAuth } from "@/components/auth/auth-provider";
import { PlanMuscleLoadPanel } from "@/components/workouts/plan-muscle-load-panel";
import { TrainPageContainer } from "@/components/workouts/train-ui";
import { useTrainTranslation } from "@/lib/i18n/train";
import { getWorkoutPlanById } from "@/services/database/workout-plan-loader";
import type { UserWorkoutPlan } from "@/types";

export function WorkoutPlanWeeklyMuscleLoad() {
  const params = useParams<{ planId: string }>();
  const { user } = useAuth();
  const { language, dir } = useTrainTranslation();
  const [plan, setPlan] = useState<UserWorkoutPlan | null>(null);

  useEffect(() => {
    let current = true;
    if (!user?.id) return;
    void getWorkoutPlanById(user.id, params.planId)
      .then((value) => {
        if (current) setPlan(value);
      })
      .catch(() => {
        if (current) setPlan(null);
      });
    return () => {
      current = false;
    };
  }, [params.planId, user?.id]);

  if (!plan) return null;

  return (
    <TrainPageContainer
      className="pt-0 pb-[calc(var(--active-workout-controller-height,0px)+1rem)] lg:pb-0"
      dir={dir}
      data-phase4b-plan-details-analysis
      data-phase4b-plan-details-bottom-reserve
    >
      <PlanMuscleLoadPanel
        days={programDaysForDate(plan,todayIso())}
        defaultScope="entire_plan"
        variant="details"
        language={language}
      />
    </TrainPageContainer>
  );
}
