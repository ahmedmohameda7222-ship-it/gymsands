"use client";

import { useMemo, useState, useEffect } from "react";

import { MuscleHeatMap } from "@/components/train/muscle-heat-map/muscle-heat-map";
import { getLibraryPlanMappings } from "@/services/activity-catalog/client";
import { getAdvancedExercisePreview, type AdvancedMuscleMappingReference } from "@/lib/train/muscle-intelligence/advanced-exposure";
import { Button } from "@/components/ui/button";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  getMuscleHeatMapLabels,
  getMuscleIntelligenceCopy
} from "@/lib/train/muscle-intelligence/muscle-intelligence-ui-copy";
import {
  calculateExerciseAdvancedMusclePreview,
  planMappingIdentifier,
  planMappingNeedsPublishedLookup,
  type PlanMuscleExerciseLike
} from "@/lib/train/muscle-intelligence/plan-advanced-analysis";

export function ExerciseMusclePreview({
  exercise,
  language
}: {
  exercise: (PlanMuscleExerciseLike & { name?: string | null; exercise_name?: string | null }) | null;
  language: SupportedLanguage;
}) {
  const [mobileView, setMobileView] = useState<"front" | "back">("front");
  const resolvedLanguage = language ?? "en";
  const text = getMuscleIntelligenceCopy(resolvedLanguage);
  const labels = useMemo(() => getMuscleHeatMapLabels(resolvedLanguage), [resolvedLanguage]);
  const localAnalysis = useMemo(() => {
    if (!exercise) return null;
    try {
      return calculateExerciseAdvancedMusclePreview(exercise);
    } catch {
      return null;
    }
  }, [exercise]);
  const candidate=exercise?.is_global===false&&typeof exercise.id==="string"&&/^[a-f0-9-]{36}$/i.test(exercise.id)?exercise.id:exercise?planMappingIdentifier(exercise):null;
  const needsPublishedLookup=planMappingNeedsPublishedLookup(candidate);
  const [reloadRevision,setReloadRevision]=useState(0);
  const [remote,setRemote]=useState<{id:string;mapping:AdvancedMuscleMappingReference|null}|null>(null);
  useEffect(()=>{
    if(!candidate||(!needsPublishedLookup&&localAnalysis))return;
    const controller=new AbortController();
    void getLibraryPlanMappings([candidate],{signal:controller.signal},true).then(result=>{
      if(!controller.signal.aborted)setRemote({id:candidate,mapping:result.mappings[candidate]??null});
    }).catch(()=>{if(!controller.signal.aborted)setRemote({id:candidate,mapping:null});});
    return ()=>controller.abort();
  },[candidate,localAnalysis,needsPublishedLookup,reloadRevision]);
  const mapping=remote?.id===candidate?remote.mapping:null;
  const analysis=useMemo(()=>{try{return needsPublishedLookup?(mapping?getAdvancedExercisePreview(mapping):null):(localAnalysis??(mapping?getAdvancedExercisePreview(mapping):null));}catch{return null;}},[localAnalysis,mapping,needsPublishedLookup]);
  const loading=Boolean(candidate&&(needsPublishedLookup||!localAnalysis)&&remote?.id!==candidate);
  const name = exercise?.name || exercise?.exercise_name || null;
  const state = !exercise ? "empty" : loading ? "loading" : analysis ? "ready" : "unavailable";
  const disclosure = mapping?.targetType==="custom_exercise" ? (language==="ar"?"تقدير تشريحي شخصي، وليس قياسًا للحمل التدريبي.":language==="de"?"Persönliche anatomische Schätzung, keine Messung der Trainingsbelastung.":"Personal anatomical estimate, not a measurement of training load.") : exercise && !analysis && !loading ? text.unavailableDisclosure : null;

  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4" aria-labelledby="phase4b-exercise-preview-heading" data-phase4b-exercise-preview>
      <div>
        <h2 id="phase4b-exercise-preview-heading" className="text-lg font-semibold">{text.exercisePreviewTitle}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {name ? `${name} · ${text.exercisePreviewDescription}` : text.focusPrompt}
        </p>
      </div>
      {candidate && !loading && !analysis ? <Button type="button" size="sm" variant="outline" className="mt-3 min-h-10" onClick={()=>{setRemote(null);setReloadRevision(value=>value+1);}}>{text.retry}</Button> : null}
      <div className="mt-3 flex justify-center gap-2 sm:hidden">
        <Button type="button" size="sm" variant={mobileView === "front" ? "default" : "outline"} aria-pressed={mobileView === "front"} onClick={() => setMobileView("front")}>{text.front}</Button>
        <Button type="button" size="sm" variant={mobileView === "back" ? "default" : "outline"} aria-pressed={mobileView === "back"} onClick={() => setMobileView("back")}>{text.back}</Button>
      </div>
      <div className="mt-4 sm:hidden">
        <MuscleHeatMap mode="exercise_preview" view={mobileView} state={state} analysis={analysis} labels={labels} disclosure={disclosure} />
      </div>
      <div className="mt-4 hidden sm:block">
        <MuscleHeatMap mode="exercise_preview" view="both" state={state} analysis={analysis} labels={labels} disclosure={disclosure} />
      </div>
    </section>
  );
}
