// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const localeState = vi.hoisted(() => ({ language: "en" as "en" | "de" | "ar" }));
vi.mock("@/lib/i18n/nutrition-v1", () => ({
  useNutritionV1Translation: () => ({ language: localeState.language, dir: localeState.language === "ar" ? "rtl" : "ltr" }),
}));

import { MealSlotSection } from "./meal-slot-section";
import type { PlannedOccurrenceRow } from "@/services/nutrition-v1/server/meal-plan";

const labels = {
  en: { planned: "planned", completed: "Completed as planned", completed_changed: "Completed with changes", skipped: "skipped", eat: "Mark eaten" },
  de: { planned: "geplant", completed: "Wie geplant abgeschlossen", completed_changed: "Mit Änderungen abgeschlossen", skipped: "übersprungen", eat: "Als gegessen markieren" },
  ar: { planned: "مخطط", completed: "مكتملة كما خُطط لها", completed_changed: "مكتملة مع تعديلات", skipped: "تم التخطي", eat: "تم تناوله" },
};
const statuses = ["planned", "completed", "completed_changed", "skipped"] as const;

describe.each(["en", "de", "ar"] as const)("meal slot execution status (%s)", (language) => {
  for (const status of statuses) {
    for (const allowExecution of [true, false]) {
      it(`renders ${status} accurately, execution allowed: ${allowExecution}`, () => {
        localeState.language = language;
        const item: PlannedOccurrenceRow = {
          id: "fixture", plan_date: "2026-12-14", meal_slot_key: "Lunch", position: 0, source_type: "recipe",
          source_id: null, source_version_id: null, resolved_quantity: 1, resolved_serving_label: "1 bowl",
          frozen_name: "Chicken rice bowl", frozen_snapshot: {}, status,
        };
        const html = renderToStaticMarkup(createElement(MealSlotSection, {
          label: "Lunch", items: [item], allowExecution,
          onAdd: vi.fn(), onMarkEaten: vi.fn(), onLogWithChanges: vi.fn(), onSkip: vi.fn(),
          onEdit: vi.fn(), onMove: vi.fn(), onCopy: vi.fn(),
        }));
        const metadata = html.match(/<p class="mt-0\.5 text-xs text-muted-foreground">([\s\S]*?)<\/p>/)?.[1];
        expect(metadata).toBeDefined();
        expect(metadata?.endsWith(labels[language][status])).toBe(true);
        const executable = status === "planned" && allowExecution;
        expect(html.includes(labels[language].eat)).toBe(executable);
      });
    }
  }
});
