// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const localeState = vi.hoisted(() => ({ language: "en" as "en" | "de" | "ar" }));
vi.mock("@/lib/i18n/nutrition-v1", () => ({
  useNutritionV1Translation: () => ({
    nt: (key: string) => key,
    language: localeState.language,
    dir: localeState.language === "ar" ? "rtl" : "ltr",
    locale: localeState.language,
  }),
}));

import { PlannedNutritionSummary } from "./planned-nutrition-summary";
import type { NutritionTargetValues } from "@/lib/nutrition-v1/targets";
import type { PlannedOccurrenceRow } from "@/services/nutrition-v1/server/meal-plan";

const target: NutritionTargetValues = { calories: 2200, protein_g: 160, carbs_g: 240, fat_g: 70, water_ml: 2500 };
const nutrition = { calories: 540, protein_g: 48, carbs_g: 63, fat_g: 12 };

function occurrence(snapshot: PlannedOccurrenceRow["frozen_snapshot"] = { nutrition }, status: PlannedOccurrenceRow["status"] = "planned"): PlannedOccurrenceRow {
  return { id: "fixture", plan_date: "2026-12-14", meal_slot_key: "Lunch", position: 0, source_type: "food",
    source_id: null, source_version_id: null, resolved_quantity: 1, resolved_serving_label: "1 bowl",
    frozen_name: "Chicken rice bowl", frozen_snapshot: snapshot, status };
}

function render(occurrences: PlannedOccurrenceRow[], effectiveTarget: NutritionTargetValues | null = target, showProgress = true) {
  return renderToStaticMarkup(createElement(PlannedNutritionSummary, { occurrences, target: effectiveTarget, showProgress }));
}

function expectProgress(html: string, value: number, max: number) {
  const bar = html.match(/<progress\b[^>]*>/)?.[0];
  expect(bar).toBeDefined();
  expect(bar).toContain(`value="${value}"`);
  expect(bar).toContain(`max="${max}"`);
  expect(bar).toMatch(/aria-label="[^"]+"/);
  expect(bar).toMatch(/aria-valuetext="[^"]+"/);
}

describe.each(["en", "de", "ar"] as const)("planned nutrition target indicator (%s)", (language) => {
  function localizedRender(...args: Parameters<typeof render>) {
    localeState.language = language;
    return render(...args);
  }
  it("uses the frozen planned energy, not actual Diary intake", () => expectProgress(localizedRender([occurrence()]), 540, 2200));
  it("caps visual fill above the target without changing the displayed total", () => {
    const html = localizedRender([occurrence({ nutrition: { ...nutrition, calories: 2700 } })]);
    expectProgress(html, 2200, 2200);
    expect(html).toContain(new Intl.NumberFormat(language).format(2700));
  });
  it("represents an empty known plan as zero", () => expectProgress(localizedRender([]), 0, 2200));
  it("excludes skipped occurrences", () => expectProgress(localizedRender([occurrence(), occurrence({ nutrition: { ...nutrition, calories: 400 } }, "skipped")]), 540, 2200));
  it("does not imply complete progress for partially known nutrition", () => expect(localizedRender([occurrence({ nutrition: { ...nutrition, protein_g: null } })])).not.toContain("<progress"));
  it("does not treat unknown nutrition as zero progress", () => expect(localizedRender([occurrence({})])).not.toContain("<progress"));
  it("does not present an estimate as a trusted progress measure", () => expect(localizedRender([occurrence({ estimatedNutrition: nutrition, estimated: true })])).not.toContain("<progress"));
  it("does not invent a missing target", () => expect(localizedRender([occurrence()], null)).not.toContain("<progress"));
  it("does not divide by a zero target", () => expect(localizedRender([occurrence()], { ...target, calories: 0 })).not.toContain("<progress"));
  it("preserves the existing non-iOS presentation", () => expect(localizedRender([occurrence()], target, false)).not.toContain("<progress"));
});
