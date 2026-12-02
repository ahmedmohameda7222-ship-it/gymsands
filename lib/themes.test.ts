// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createThemeBootstrapScript } from "@/lib/themes";
import { normalizeUserAppSettings, type UserAppSettings } from "@/services/database/user-settings";

const owner = "11111111-1111-4111-8111-111111111111";
afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("class");
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

describe("single Olive appearance", () => {
  it("normalizes retired palettes and accent overrides without losing unrelated preferences", () => {
    const settings = normalizeUserAppSettings({
      themeId: "retired-palette", accentColor: "retired-accent", theme: "dark", language: "de", weightUnit: "lb",
    } as unknown as Partial<UserAppSettings>, owner);
    expect(settings).toMatchObject({ themeId: "olive", accentColor: "olive", theme: "dark", language: "de", weightUnit: "lb", userId: owner });
  });
  it.each([
    ["light", true, false], ["dark", false, true], ["system", true, true], ["system", false, false],
  ] as const)("applies %s mode using only Olive, regardless of old palette cache", (mode, systemDark, expectedDark) => {
    localStorage.setItem("plaivra-theme-id", "retired-palette");
    localStorage.setItem("fitlife-theme-id", "retired-palette");
    localStorage.setItem("plaivra-appearance-mode", mode);
    vi.stubGlobal("matchMedia", () => ({ matches: systemDark }));
    window.eval(createThemeBootstrapScript());
    expect(document.documentElement.dataset.theme).toBe("olive");
    expect(document.documentElement.classList.contains("dark")).toBe(expectedDark);
    expect(localStorage.getItem("plaivra-theme-id")).toBeNull();
    expect(localStorage.getItem("fitlife-theme-id")).toBeNull();
  });
});
