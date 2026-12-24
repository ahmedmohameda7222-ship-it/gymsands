"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Archive, ArrowLeft, Check, Copy, Dumbbell, Pencil, Play, Star, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { phasedProgramSummary } from "@/lib/workouts/program-phases";
import { PhasedWorkoutProgramDetail } from "@/components/workouts/phased-workout-program";
import { WorkoutAiActionPanel } from "@/components/ai/workout-ai-action-panel";
import { useAuth } from "@/components/auth/auth-provider";
import { PageHeading } from "@/components/layout/page-heading";
import { TrainPageContainer } from "@/components/workouts/train-ui";
import { TrainWeekSelector, type TrainWeekItem } from "@/components/workouts/train-week-selector";
import { ActionMenu, ActionMenuItem } from "@/components/ui/action-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ErrorState } from "@/components/ui/state-views";
import { useToast } from "@/components/ui/toaster";
import { todayIso } from "@/lib/date-utils";
import { resolveTodayWorkout, todayWorkoutActionHref, workoutSessionLocalDate } from "@/lib/dashboard/today-model";
import { userSafeError } from "@/lib/error-formatting";
import { useTrainTranslation } from "@/lib/i18n/train";
import { formatExerciseDisplayList } from "@/lib/train/exercise-display";
import { workoutPlanDetailActions } from "@/lib/workouts/train-overview-runtime";
import { buildTrainWeek } from "@/lib/workouts/train-week";
import { useUserSettings } from "@/lib/settings/user-settings-context";
import {
  archiveWorkoutPlan,
  deleteWorkoutPlan,
  duplicateWorkoutPlan,
  getWorkoutPlanById,
  workoutsFromLoadedPlanDay
} from "@/services/database/workout-plan-loader";
import { setDefaultUserWorkoutPlan } from "@/services/database/workout-plans";
import { getOpenWorkoutSessionWithStatus, getWorkoutActivity } from "@/services/database/workout-sessions";
import type { UserWorkoutPlan, WorkoutSession } from "@/types";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export function WorkoutPlanDetail() {
  const params = useParams<{ planId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const { dialog, ask } = useConfirm();
  const { language, dir, locale, tr } = useTrainTranslation();
  const { settings } = useUserSettings();
  const [plan, setPlan] = useState<UserWorkoutPlan | null>(null);
  const [activity, setActivity] = useState<WorkoutSession[]>([]);
  const [openSession, setOpenSession] = useState<WorkoutSession | null>(null);
  const [selectedWeekday, setSelectedWeekday] = useState<(typeof weekdays)[number]>(weekdays[new Date().getDay()]);
  const [loading, setLoading] = useState(true);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    async function load() {
      if (!user?.id) return;
      setLoading(true);
      setError(null);
      try {
        const nextPlan = await getWorkoutPlanById(user.id, params.planId);
        if (!current) return;
        setPlan(nextPlan);
        const requestedDayId = searchParams.get("day");
        const requestedDay = requestedDayId ? nextPlan?.days.find((day) => day.id === requestedDayId) : null;
        setSelectedWeekday((requestedDay?.weekday as (typeof weekdays)[number] | null) ?? weekdays[new Date().getDay()]);
      } catch (loadError) {
        if (current) setError(userSafeError(loadError, tr("planLoadFailedDescription")));
      } finally {
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [params.planId, searchParams, tr, user]);

  useEffect(() => {
    let current = true;
    async function loadStatus() {
      if (!user?.id) return;
      setStatusLoading(true);
      setStatusUnavailable(false);
      const [historyResult, openResult] = await Promise.allSettled([
        getWorkoutActivity(user.id, 180, { throwOnError: true }),
        getOpenWorkoutSessionWithStatus(user.id)
      ]);
      if (!current) return;
      if (historyResult.status === "fulfilled") setActivity(historyResult.value);
      if (openResult.status === "fulfilled") setOpenSession(openResult.value.session);
      if (historyResult.status === "rejected" || openResult.status === "rejected" || (openResult.status === "fulfilled" && openResult.value.error)) setStatusUnavailable(true);
      setStatusLoading(false);
    }
    void loadStatus();
    return () => { current = false; };
  }, [user]);

  const selectedDay = useMemo(() => plan?.days.find((day) => day.weekday === selectedWeekday) ?? null, [plan, selectedWeekday]);
  const exercises = useMemo(() => selectedDay ? workoutsFromLoadedPlanDay(selectedDay) : [], [selectedDay]);
  const selectedIsToday = selectedWeekday === weekdays[new Date().getDay()];
  const resolvedPlanDayId = selectedIsToday ? openSession?.plan_day_id ?? selectedDay?.id ?? null : null;
  const resolution = useMemo(() => resolveTodayWorkout({
    today: todayIso(),
    planDayId: resolvedPlanDayId,
    openSessionId: selectedIsToday ? openSession?.id ?? null : null,
    sessions: activity
  }), [activity, openSession?.id, resolvedPlanDayId, selectedIsToday]);
  const actionHref = selectedIsToday ? todayWorkoutActionHref(resolution, resolvedPlanDayId, openSession) : null;
  const actionLabel = resolution.state === "completed" ? tr("viewCompletedWorkout") : resolution.state === "active" ? tr("resumeWorkout") : tr("startWorkout");
  const archived = Boolean(plan?.archived_at);
  const allowedActions = plan ? workoutPlanDetailActions(plan) : [];
  const today = todayIso();
  const week = useMemo(() => buildTrainWeek(settings.weekStartsOn, new Date(`${today}T12:00:00`)), [settings.weekStartsOn, today]);
  const selectedIso = week.find((item) => item.weekday === selectedWeekday)?.iso ?? today;
  const weekItems = useMemo<TrainWeekItem[]>(() => week.map((item) => {
    const day = plan?.days.find((candidate) => candidate.weekday === item.weekday) ?? null;
    const session = day ? activity.find((candidate) => candidate.plan_day_id === day.id && workoutSessionLocalDate(candidate) === item.iso) : null;
    const itemStatus: TrainWeekItem["status"] = item.iso === today && day?.id === resolvedPlanDayId
      ? resolution.state === "active" ? "active" : resolution.state === "completed" ? "completed" : resolution.state === "skipped" ? "skipped" : day ? "scheduled" : "rest"
      : session?.status === "completed" ? "completed" : session?.status === "skipped" ? "skipped" : day ? "scheduled" : "rest";
    return { ...item, title: day?.day_name ?? tr("restDay"), status: itemStatus, isToday: item.iso === today, stateLabel: itemStatus === "active" ? tr("inProgress") : itemStatus === "completed" ? tr("completed") : itemStatus === "skipped" ? tr("skippedToday") : itemStatus === "scheduled" ? tr("scheduled") : tr("rest") };
  }), [activity, plan?.days, resolution.state, resolvedPlanDayId, today, tr, week]);
  const nextTrainingDay = useMemo(() => {
    if (!plan) return null;
    const selectedIndex = weekdays.indexOf(selectedWeekday);
    return [...plan.days]
      .filter((day) => day.weekday && day.exercises.length)
      .sort((left, right) => ((weekdays.indexOf(left.weekday!) - selectedIndex + 7) % 7 || 7) - ((weekdays.indexOf(right.weekday!) - selectedIndex + 7) % 7 || 7))[0] ?? null;
  }, [plan, selectedWeekday]);

  async function runAction(action: () => Promise<unknown>, success: string, redirect = false) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      toast({ title: success });
      if (redirect) router.push("/my-workout/plans");
      else if (plan) {
        const refreshed = await getWorkoutPlanById(user!.id, plan.id);
        if (refreshed) setPlan(refreshed);
      }
    } catch (actionError) {
      toast({ title: tr("planNotChanged"), description: userSafeError(actionError), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="space-y-4" aria-busy="true"><div className="h-9 w-56 animate-pulse rounded-lg bg-muted" /><div className="h-64 animate-pulse rounded-2xl bg-muted" /></div>;
  }

  if (error) return <ErrorState title={tr("planUnavailable")} description={error} onRetry={() => window.location.reload()} />;

  if (!plan) {
    return (
      <Card><CardContent className="space-y-4 p-6">
        <p className="font-semibold">{tr("planNotFound")}</p>
        <Button asChild variant="outline"><Link href="/my-workout/plans"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {tr("backToTrain")}</Link></Button>
      </CardContent></Card>
    );
  }

  const exerciseCount = plan.days.reduce((sum, day) => sum + day.exercises.length, 0);

  return (
    <TrainPageContainer className="space-y-8" dir={dir} data-ios-train-detail>
      <Button asChild variant="ghost" className="min-h-11 px-2"><Link href="/my-workout/plans"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {tr("backToTrain")}</Link></Button>
      <PageHeading
        title={plan.name}
        description={plan.description || tr("planDetailsDescription")}
        action={
          <div className="flex flex-wrap gap-2">
            {!plan.program_start_date && allowedActions.includes("edit") ? <Button asChild><Link href={`/my-workout/plans/${plan.id}/edit`}><Pencil className="h-4 w-4" /> {tr("editManually")}</Link></Button> : null}
            {!plan.program_start_date && allowedActions.includes("adjust") ? <WorkoutAiActionPanel compact sourceType="workout_plan" sourceId={plan.id} context={{ workout_plan: plan, selected_day: selectedDay }} actions={[{ type: "rebalance_week", label: tr("adjustWithChatGpt"), description: tr("adjustPlanDescription") }]} /> : null}
            <ActionMenu label={`${tr("moreActions")}: ${plan.name}`} visibleLabel={tr("moreActions")} disabled={busy}>
              {allowedActions.includes("activate") && !plan.is_active ? <ActionMenuItem onSelect={() => void runAction(() => setDefaultUserWorkoutPlan(user!.id, plan.id, plan.program_start_date&&plan.program_start_date>todayIso()?plan.program_start_date:todayIso()), tr("activePlanUpdated"))}><Star className="me-2 inline h-4 w-4" /> {archived ? tr("restoreActivate") : tr("setActive")}</ActionMenuItem> : null}
              {allowedActions.includes("duplicate") ? <ActionMenuItem onSelect={() => void runAction(() => duplicateWorkoutPlan(user!.id, plan.id), tr("planDuplicated"))}><Copy className="me-2 inline h-4 w-4" /> {tr("duplicate")}</ActionMenuItem> : null}
              {allowedActions.includes("archive") ? <ActionMenuItem onSelect={() => ask({ title: tr("archive"), description: tr("planArchivedDescription"), confirmLabel: tr("archive"), onConfirm: () => void runAction(() => archiveWorkoutPlan(user!.id, plan.id), tr("planArchived"), true) })}><Archive className="me-2 inline h-4 w-4" /> {tr("archive")}</ActionMenuItem> : null}
              {allowedActions.includes("delete") ? <ActionMenuItem destructive onSelect={() => ask({ title: tr("deleteTitle"), description: tr("deleteDescription"), confirmLabel: tr("deletePermanently"), variant: "destructive", onConfirm: () => void runAction(() => deleteWorkoutPlan(user!.id, plan.id), tr("planDeleted"), true) })}><Trash2 className="me-2 inline h-4 w-4" /> {tr("deletePermanently")}</ActionMenuItem> : null}
            </ActionMenu>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {plan.is_active ? <Badge><Star className="me-1 h-3.5 w-3.5" /> {tr("active")}</Badge> : null}
        {archived ? <Badge variant="outline">{tr("archived")}</Badge> : null}
        <Badge variant="outline">{plan.program_start_date?phasedProgramSummary(plan,language):tr("trainingDays", { count: plan.days.length })}</Badge>
        <Badge variant="outline">{tr("exercises", { count: exerciseCount })}</Badge>
        {plan.program_duration_weeks ? <Badge variant="outline">{tr("programWeeks", { count: plan.program_duration_weeks })}</Badge> : null}
        {plan.goal ? <Badge variant="outline">{plan.goal}</Badge> : null}
      </div>

      {archived ? <div className="rounded-2xl border border-warning/40 bg-warning/10 p-4"><p className="font-semibold">{tr("archived")}</p><p className="mt-1 text-sm text-muted-foreground">{tr("archivedMessage")}</p></div> : null}

      {plan.program_start_date ? <PhasedWorkoutProgramDetail plan={plan} onUpdated={setPlan}/> : <>
      <section aria-labelledby="plan-week-heading" className="space-y-3">
        <div><h2 id="plan-week-heading" className="text-xl font-semibold">{tr("planWeek")}</h2><p className="text-sm text-muted-foreground">{tr("planWeekDescription")}</p></div>
        <TrainWeekSelector items={weekItems} selectedIso={selectedIso} onSelect={(iso) => { const selected = week.find((item) => item.iso === iso); if (selected) setSelectedWeekday(selected.weekday); }} label={tr("planWeek")} locale={locale} todayLabel={tr("todayLabel")} selectedLabel={tr("selectedDay")} idBase="train-plan-week" panelId="train-plan-week-panel" />
      </section>

      <Card id="train-plan-week-panel" role="tabpanel" aria-labelledby={`train-plan-week-tab-${selectedIso}`} className="overflow-hidden" data-plan-selected-day>
        <CardContent className="p-0">
          <div className="flex flex-col gap-4 border-b bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div><p className="text-sm text-muted-foreground">{new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + weekdays.indexOf(selectedWeekday)))}</p><h2 className="text-2xl font-semibold">{selectedDay?.day_name || tr("restDay")}</h2>{selectedDay && plan.session_duration_minutes ? <p className="mt-1 text-sm text-muted-foreground">{tr("aboutMinutes", { count: plan.session_duration_minutes })}</p> : null}{selectedDay?.notes ? <p className="mt-1 text-sm text-muted-foreground">{selectedDay.notes}</p> : !selectedDay && nextTrainingDay ? <p className="mt-1 text-sm text-muted-foreground">{tr("nextWorkout", { workout: nextTrainingDay.day_name, weekday: new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + weekdays.indexOf(nextTrainingDay.weekday!))) })}</p> : null}</div>
            {allowedActions.includes("start") && plan.is_active && selectedIsToday && statusLoading ? <Badge variant="outline">{tr("checkingStatus")}</Badge> : allowedActions.includes("start") && plan.is_active && selectedIsToday && statusUnavailable && resolution.state !== "active" ? <Badge variant="outline">{tr("statusUnavailable")}</Badge> : allowedActions.includes("start") && plan.is_active && selectedIsToday && resolution.state === "skipped" ? <Badge variant="outline">{tr("skippedToday")}</Badge> : allowedActions.includes(resolution.state === "active" ? "resume" : "start") && plan.is_active && selectedIsToday && actionHref && (exercises.length || resolution.state === "active") ? <Button asChild size="lg"><Link href={actionHref}>{resolution.state === "completed" ? <Check className="h-4 w-4" /> : <Play className="h-4 w-4" />}{actionLabel}</Link></Button> : <Badge variant="outline">{archived ? tr("archived") : tr("reviewOnly")}</Badge>}
          </div>
          <ol className="divide-y">
            {exercises.map((exercise, index) => (
              <li key={exercise.id || `${exercise.name}-${index}`} className="grid min-h-16 grid-cols-[36px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 p-4 sm:grid-cols-[36px_minmax(0,1fr)_auto_auto] sm:gap-x-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{index + 1}</span>
                <div className="min-w-0"><p className="truncate font-semibold">{exercise.name}</p><p className="truncate text-sm text-muted-foreground">{formatExerciseDisplayList(exercise.target_muscle, language, "muscle") || tr("general")} · {formatExerciseDisplayList(exercise.equipment, language, "equipment") || tr("noEquipment")}</p></div>
                <div className="col-start-2 text-sm sm:col-start-auto sm:text-end"><p className="font-medium">{tr("setsReps", { sets: exercise.sets ?? 3, reps: exercise.reps || "8–12" })}</p>{exercise.rest_seconds !== null && exercise.rest_seconds !== undefined ? <p className="text-muted-foreground">{tr("secondsRest", { count: exercise.rest_seconds })}</p> : null}</div>
                <Button asChild variant="ghost" className="col-start-2 min-h-11 justify-self-start px-2 sm:col-start-auto sm:justify-self-end"><Link href={`/my-workout/exercises/${exercise.plan_exercise_id ?? exercise.id}`}>{tr("details")}</Link></Button>
              </li>
            ))}
            {!exercises.length ? (
              <li className="grid min-h-32 place-items-center p-5 text-center">
                <div className="max-w-md"><Dumbbell className="mx-auto mb-2 h-6 w-6 text-muted-foreground" /><p className="font-medium">{tr("restDay")}</p>{selectedDay ? <p className="text-sm text-muted-foreground">{tr("noExercisesDayDescription")}</p> : nextTrainingDay ? <><p className="text-sm text-muted-foreground">{tr("nextWorkout", { workout: nextTrainingDay.day_name, weekday: new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + weekdays.indexOf(nextTrainingDay.weekday!))) })}</p><Button asChild variant="ghost" className="mt-2 min-h-11"><Link href={`/my-workout/plans/${plan.id}?day=${nextTrainingDay.id}`}>{tr("viewNextWorkout")}</Link></Button></> : null}</div>
              </li>
            ) : null}
          </ol>
        </CardContent>
      </Card>

      </>}
      {dialog}
    </TrainPageContainer>
  );
}
