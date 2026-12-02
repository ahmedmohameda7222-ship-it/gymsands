// Plaivra has one fixed brand palette. CSS owns its light and dark tokens.
export const defaultThemeId = "olive" as const;
export type ThemeId = typeof defaultThemeId;
export type AppearanceMode = "light" | "dark" | "system";
export const appearanceCacheKey = "plaivra-appearance-mode";

export function normalizeAppearance(value: unknown): AppearanceMode {
  return value === "light" || value === "dark" ? value : "system";
}

export function readCachedAppearance(): AppearanceMode {
  if (typeof window === "undefined") return "system";
  try {
    return normalizeAppearance(window.localStorage.getItem(appearanceCacheKey));
  } catch {
    return "system";
  }
}

export function cacheAppearance(mode: AppearanceMode) {
  try {
    window.localStorage.setItem(appearanceCacheKey, normalizeAppearance(mode));
    // Remove obsolete paint caches without touching any account data.
    window.localStorage.removeItem("plaivra-theme-id");
    window.localStorage.removeItem("fitlife-theme-id");
  } catch {
    // Appearance must still work when local storage is unavailable.
  }
}

export function createThemeBootstrapScript() {
  return '(' + function () {
    const root = document.documentElement;
    let mode = "system";
    try {
      const cached = window.localStorage.getItem("plaivra-appearance-mode");
      if (cached === "light" || cached === "dark") mode = cached;
      window.localStorage.removeItem("plaivra-theme-id");
      window.localStorage.removeItem("fitlife-theme-id");
    } catch { /* Storage is optional. */ }
    root.dataset.theme = "olive";
    delete root.dataset.accent;
    root.classList.toggle("dark", mode === "dark" ||
      (mode === "system" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches)));
  }.toString() + ')();';
}
