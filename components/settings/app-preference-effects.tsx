"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { synchronizeClientLanguagePreference } from "@/lib/i18n/client-language-preference";
import { getLocaleMetadata } from "@/lib/i18n/config";
import { resolveLocale } from "@/lib/i18n/locale-resolution";
import { useUserSettings } from "@/lib/settings/user-settings-context";
import { cacheAppearance } from "@/lib/themes";

function getBrowserLanguageHeader() {
  if (typeof navigator === "undefined") return "";
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  return languages.filter(Boolean).join(",");
}

export function AppPreferenceEffects() {
  const { settings, isLoadingSettings } = useUserSettings();
  const router = useRouter();

  useEffect(() => {
    const root = document.documentElement;
    const language = resolveLocale({
      preference: settings.language,
      acceptLanguage: getBrowserLanguageHeader()
    });
    const { direction } = getLocaleMetadata(language);
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const applyAppearance = () => {
      root.classList.toggle("dark", settings.theme === "dark" ||
        (settings.theme === "system" && Boolean(media?.matches)));
    };
    applyAppearance();
    if (settings.theme === "system") media?.addEventListener?.("change", applyAppearance);
    root.classList.toggle("reduce-motion", settings.reduceAnimations);
    root.classList.toggle("large-text", settings.largeTextMode);
    root.classList.toggle("compact-mode", settings.compactMode);
    root.dataset.theme = "olive";
    delete root.dataset.accent;
    root.lang = language;
    root.dir = direction;

    const cleanup = () => media?.removeEventListener?.("change", applyAppearance);
    if (isLoadingSettings) return cleanup;

    cacheAppearance(settings.theme);
    synchronizeClientLanguagePreference(settings.language);

    const requestLocale = root.dataset.requestLocale;
    if (!requestLocale || requestLocale === language) {
      delete root.dataset.localeRefreshTarget;
      return cleanup;
    }

    if (root.dataset.localeRefreshTarget === language) return cleanup;
    root.dataset.localeRefreshTarget = language;
    router.refresh();
    return cleanup;
  }, [isLoadingSettings, router, settings]);

  return null;
}
