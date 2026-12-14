// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyNutritionPreferenceInput } from "@/lib/meals/food-preferences-state";

const mock = vi.hoisted(() => ({
  owner: "owner-a" as string | undefined,
  loadFitness: vi.fn(), loadFood: vi.fn(), saveFitness: vi.fn(), saveFood: vi.fn(), toast: vi.fn()
}));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ user: mock.owner ? { id: mock.owner } : null }) }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: mock.toast }) }));
vi.mock("@/lib/i18n/use-translation", () => ({ useTranslation: () => ({ language: "en", dir: "ltr" }) }));
vi.mock("@/services/database/execution-layer", () => ({
  getFitnessConstraints: mock.loadFitness, upsertFitnessConstraints: mock.saveFitness,
  getNutritionPreferenceProfile: mock.loadFood, upsertNutritionPreferenceProfile: mock.saveFood
}));

import { FitnessConstraintsCard, NutritionPreferenceCard } from "./execution-profiles";
import { FoodPreferencesForm } from "@/components/meals/my-meal-plan/food-preferences-form";

const fitness = { injury_or_limitation_labels: [], areas_to_protect: [], movement_restrictions: "Stored context", nutrition_restrictions: null, legacy_context_notes: "Legacy note" };
const food = { ...emptyNutritionPreferenceInput, allergies: "Stored context", ingredient_reuse_preference: "Retain existing value" };
let root: Root;
let host: HTMLDivElement;
const render = (Page: React.ComponentType) => act(async () => { root.render(<Page />); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.includes(text))!;
function change(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mock.owner = "owner-a";
  for (const fn of [mock.loadFitness, mock.loadFood, mock.saveFitness, mock.saveFood, mock.toast]) fn.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

for (const [label, Page, load, save, stored, selector, saveLabel] of [
  ["fitness", FitnessConstraintsCard, mock.loadFitness, mock.saveFitness, fitness, "textarea", "Save fitness constraints"],
  ["coaching food", NutritionPreferenceCard, mock.loadFood, mock.saveFood, food, "#allergies", "Save changes"],
  ["meal plan food", FoodPreferencesForm, mock.loadFood, mock.saveFood, food, "#allergies", "Save changes"]
] as const) {
  const field = () => host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  describe(label, () => {
    it("does not expose defaults after load failure and retries the saved profile", async () => {
      load.mockRejectedValueOnce(new Error("Offline"));
      await render(Page);
      expect(field()).toBeNull();
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
      if (label !== "fitness") expect(host.querySelector('[role="alert"]')?.textContent?.match(/Food preferences could not be loaded\./g)).toHaveLength(1);
      load.mockResolvedValueOnce(stored);
      await act(async () => button("Retry").click());
      expect(field().value).toBe("Stored context");
      expect(button(saveLabel).disabled).toBe(true);
      expect(save).not.toHaveBeenCalled();
    });

    it("blocks concurrent saves, disables inputs and keeps a failed draft", async () => {
      load.mockResolvedValueOnce(stored);
      await render(Page);
      await act(async () => change(field(), "Unsaved draft"));
      const request = deferred();
      save.mockReturnValueOnce(request.promise);
      await act(async () => { const submit = button(saveLabel); submit.click(); submit.click(); });
      expect(save).toHaveBeenCalledTimes(1);
      expect(field().disabled).toBe(true);
      if (label !== "fitness") expect(save.mock.calls[0][1].ingredient_reuse_preference).toBe("Retain existing value");
      await act(async () => request.reject(new Error("Offline")));
      expect(field().value).toBe("Unsaved draft");
      expect(field().disabled).toBe(false);
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
      expect(button(saveLabel).disabled).toBe(false);
    });

    it("ignores a previous owner's late load and save", async () => {
      const old = deferred();
      load.mockReturnValueOnce(old.promise);
      await render(Page);
      mock.owner = "owner-b";
      load.mockResolvedValueOnce(null);
      await render(Page);
      await act(async () => old.resolve(stored));
      expect(field().value).toBe("");
      await act(async () => change(field(), "Second owner draft"));
      const write = deferred();
      save.mockReturnValueOnce(write.promise);
      await act(async () => button(saveLabel).click());
      expect(save.mock.calls[0][0]).toBe("owner-b");
      mock.owner = "owner-c";
      load.mockResolvedValueOnce(null);
      await render(Page);
      await act(async () => write.resolve(stored));
      expect(field().value).toBe("");
      expect(mock.toast).not.toHaveBeenCalled();
      expect(button(saveLabel).disabled).toBe(true);
    });
  });
}
