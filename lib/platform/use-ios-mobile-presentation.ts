"use client";

import { useSyncExternalStore } from "react";

const compactQuery = "(max-width: 1023px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getSnapshot() {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(compactQuery).matches &&
    document.documentElement.dataset.plaivraPresentation === "ios";
}

// Presentation only. Server markup keeps the existing layout until hydration.
export function useIosMobilePresentation() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
