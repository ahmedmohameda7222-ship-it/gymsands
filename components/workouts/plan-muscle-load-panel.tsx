"use client";

import { isExplicitNonResistancePrescription } from "@/lib/workouts/phased-prescription-target";

import { useEffect, useMemo, useState } from "react";

import { MuscleHeatMap, type MuscleHeatMapState } from "@/components/train/muscle-heat-map/muscle-heat-map";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  getMuscleHeatMapLabels,
  getMuscleIntelligenceCopy,
  interpolateMuscleCopy
} from "@/lib/train/muscle-intelligence/muscle-intelligence-ui-copy";
import {
  calculatePlanAdvancedMuscleExposure,
  planMappingIdentifier,
  planMappingNeedsPublishedLookup,
  type LibraryPlanMappings,
  type PlanMuscleDayLike
} from "@/lib/train/muscle-intelligence/plan-advanced-analysis";
import { cn } from "@/lib/utils";
import { getLibraryPlanMappings } from "@/services/activity-catalog/client";

export type PlanMuscleLoadPanelProps = {
  days: readonly PlanMuscleDayLike[];
  activeDayIndex?: number;
  defaultScope: "current_day" | "entire_plan";
  variant: "builder" | "review" | "details";
  language: SupportedLanguage;
  className?: string;
  titleOverride?: string;
  descriptionOverride?: string;
  showScopeControl?: boolean;
};

function stateForAnalysis(
  analysis: ReturnType<typeof calculatePlanAdvancedMuscleExposure> | null,
  failed: boolean
): MuscleHeatMapState {
  if (failed) return "error";
  if (!analysis || analysis.coverage.totalItemCount === 0) return "empty";
  if (analysis.completeness === "partial") return "partial";
  if (analysis.completeness === "unavailable") return "unavailable";
  return "ready";
}

export function PlanMuscleLoadPanel({
  days,
  activeDayIndex = 0,
  defaultScope,
  variant,
  language,
  className,
  titleOverride,
  descriptionOverride,
  showScopeControl = true
}: PlanMuscleLoadPanelProps) {
  const [scope, setScope] = useState<"current_day" | "entire_plan">(defaultScope);
  const [mobileView, setMobileView] = useState<"front" | "back">("front");
  const [detailOpen, setDetailOpen] = useState(false);
  const [reloadRevision,setReloadRevision] = useState(0);
  const selectedIds = useMemo(() => {
    const selection = scope === "current_day" ? days.slice(activeDayIndex,activeDayIndex+1) : days;
    // Unlinked curated legacy IDs stay local. Provider-linked identities use current published mappings.
    return [...new Set(selection.flatMap(day=>day.exercises.filter(exercise=>!isExplicitNonResistancePrescription(exercise)).map(planMappingIdentifier)).filter((id): id is string=>Boolean(id)&&planMappingNeedsPublishedLookup(id)))].sort().join(",");
  },[days,scope,activeDayIndex]);
  const shouldLoad = selectedIds.length>0 && (variant!=="details" || detailOpen);
  const [resolvedMappings,setResolvedMappings] = useState<{key:string;mappings:LibraryPlanMappings}|null>(null);
  useEffect(()=>{
    if(!shouldLoad) return;
    const controller=new AbortController();
    const ids=selectedIds.split(",");
    void (async()=>{
      const mappings: Record<string,LibraryPlanMappings[string]> = {};
      for(let offset=0;offset<ids.length;offset+=50) {
        const batch=ids.slice(offset,offset+50);
        try {
          const result=await getLibraryPlanMappings(batch,{signal:controller.signal});
          for(const id of batch) if(Object.hasOwn(result.mappings,id)) mappings[id]=result.mappings[id];
        } catch {
          if(controller.signal.aborted) return;
          for(const id of batch) mappings[id]=null;
        }
      }
      if(!controller.signal.aborted) setResolvedMappings({key:selectedIds,mappings});
    })();
    return ()=>controller.abort();
  },[selectedIds,shouldLoad,reloadRevision]);
  const libraryMappings = resolvedMappings?.key===selectedIds ? resolvedMappings.mappings : undefined;
  const hasCustomMapping = Object.values(libraryMappings ?? {}).some(mapping => mapping?.targetType === "custom_exercise");
  const mappingLoading = shouldLoad && !libraryMappings;
  const retryMappings = () => { setResolvedMappings(null);setReloadRevision(value=>value+1); };
  const resolvedLanguage = language ?? "en";
  const text = getMuscleIntelligenceCopy(resolvedLanguage);
  const labels = useMemo(() => getMuscleHeatMapLabels(resolvedLanguage), [resolvedLanguage]);
  const calculation = useMemo(() => {
    try {
      return {
        analysis: calculatePlanAdvancedMuscleExposure({ days, scope, activeDayIndex, libraryMappings }),
        failed: false
      };
    } catch {
      return { analysis: null, failed: true };
    }
  }, [activeDayIndex, days, scope, libraryMappings]);
  const state = mappingLoading ? "loading" : stateForAnalysis(calculation.analysis, calculation.failed);
  const title = titleOverride ?? (variant === "review" ? text.balanceTitle : variant === "details" ? text.weeklyTitle : text.plannedTitle);
  const description = descriptionOverride ?? (variant === "review"
    ? text.balanceDescription
    : variant === "details"
      ? text.weeklyDescription
      : text.plannedDescription);
  const coverage = calculation.analysis?.coverage ?? { totalItemCount: 0, includedItemCount: 0, unmappedItemCount: 0 };
  const coverageText = mappingLoading ? text.loading : (variant === "details" && !detailOpen && selectedIds && !libraryMappings) ? "—" : interpolateMuscleCopy(text.covered, {
    included: coverage.includedItemCount,
    total: coverage.totalItemCount
  });
  const disclosure = state === "partial"
    ? text.partialDisclosure
    : state === "unavailable"
      ? text.unavailableDisclosure
      : state === "empty"
        ? text.emptyDisclosure
        : null;

  const content = (
    <Card className={cn("overflow-hidden", className)} data-phase4b-plan-muscle-load data-variant={variant}>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className={variant === "details" ? "text-lg font-semibold" : "text-xl font-semibold"}>{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
          {variant !== "details" && showScopeControl ? (
            <div className="inline-flex w-full rounded-xl border p-1 sm:w-auto" aria-label={title}>
              <Button
                type="button"
                size="sm"
                variant={scope === "current_day" ? "default" : "ghost"}
                data-ios-segment-option
                className="min-h-10 flex-1 sm:flex-none"
                aria-pressed={scope === "current_day"}
                onClick={() => setScope("current_day")}
              >
                {text.currentDay}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={scope === "entire_plan" ? "default" : "ghost"}
                data-ios-segment-option
                className="min-h-10 flex-1 sm:flex-none"
                aria-pressed={scope === "entire_plan"}
                onClick={() => setScope("entire_plan")}
              >
                {text.entirePlan}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-sm">
          <span className="font-medium">{text.coverage}</span>
          <span className="text-muted-foreground">{coverageText}</span>
        </div>

        {shouldLoad && !mappingLoading && (state === "partial" || state === "unavailable" || state === "error") ? <Button type="button" size="sm" variant="outline" className="min-h-10" onClick={retryMappings}>{text.retry}</Button> : null}
        {hasCustomMapping ? <p className="text-sm text-muted-foreground" data-custom-mapping-disclosure>{resolvedLanguage === "ar" ? "يشمل تقديرات عضلية لتمارين شخصية، وليست مراجعة مكتبة التمارين الرسمية." : resolvedLanguage === "de" ? "Enthält geschätzte Muskelzuordnungen persönlicher Übungen, nicht offiziell kuratierte Bibliotheksdaten." : "Includes estimated muscle mappings for personal exercises, not curated Library mappings."}</p> : null}
        <div className="flex justify-center gap-2 sm:hidden" aria-label={`${text.front} / ${text.back}`}>
          <Button type="button" size="sm" variant={mobileView === "front" ? "default" : "outline"} aria-pressed={mobileView === "front"} onClick={() => setMobileView("front")}>{text.front}</Button>
          <Button type="button" size="sm" variant={mobileView === "back" ? "default" : "outline"} aria-pressed={mobileView === "back"} onClick={() => setMobileView("back")}>{text.back}</Button>
        </div>

        <div className="sm:hidden">
          <MuscleHeatMap
            mode={variant === "details" ? "compact" : "interactive"}
            view={mobileView}
            state={state}
            analysis={calculation.analysis}
            showLegend={variant !== "details"}
            labels={labels}
            disclosure={disclosure}
          />
        </div>
        <div className="hidden sm:block">
          <MuscleHeatMap
            mode={variant === "details" ? "compact" : "interactive"}
            view="both"
            state={state}
            analysis={calculation.analysis}
            showLegend={variant !== "details"}
            labels={labels}
            disclosure={disclosure}
          />
        </div>
      </CardContent>
    </Card>
  );

  if (variant !== "details") return content;

  return (
    <details className="group" data-phase4b-weekly-muscle-load onToggle={(event)=>setDetailOpen(event.currentTarget.open)}>
      <summary className="min-h-12 cursor-pointer list-none rounded-2xl border border-border/70 bg-card px-4 py-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {text.weeklyTitle}
        <span className="ms-2 text-sm font-normal text-muted-foreground">{coverageText}</span>
      </summary>
      <div className="mt-3">{content}</div>
    </details>
  );
}
