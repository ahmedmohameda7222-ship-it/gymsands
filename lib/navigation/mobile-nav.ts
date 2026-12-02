export const MOBILE_NAV_ITEMS = [
  { id: "today", kind: "route", href: "/dashboard" },
  { id: "train", kind: "route", href: "/my-workout/plans" },
  { id: "quick-log", kind: "action" },
  { id: "eat", kind: "route", href: "/calories" },
  { id: "chatgpt", kind: "action" }
] as const;

export type TrainNavigationTarget = "train" | "exercise-library" | "workout-history";

export function getTrainNavigationTarget(pathname: string): TrainNavigationTarget | null {
  if (pathname === "/workout-history" || pathname.startsWith("/workout-history/")) return "workout-history";
  if (pathname === "/workouts" || (pathname.startsWith("/workouts/") && !pathname.startsWith("/workouts/session/"))) {
    return "exercise-library";
  }
  if (pathname === "/my-workout" || pathname.startsWith("/my-workout/") || pathname.startsWith("/workouts/session/") || pathname === "/today-workout") {
    return "train";
  }
  return null;
}

export function isMobileRouteActive(pathname: string, id: "today" | "train" | "eat") {
  if (id === "today") return pathname === "/dashboard";
  if (id === "train") return getTrainNavigationTarget(pathname) === "train";
  return pathname.startsWith("/calories") || pathname.startsWith("/my-meal-plan") || pathname.startsWith("/my-recipes");
}

// The iOS web presentation has separate destinations; the legacy contract remains unchanged.
export const IOS_MOBILE_TABS = [
  { id: "today", href: "/dashboard" },
  { id: "train", href: "/my-workout/plans" },
  { id: "eat", href: "/calories" },
  { id: "progress", href: "/progress" }
] as const;

export type IosMobileTab = (typeof IOS_MOBILE_TABS)[number]["id"];

function within(pathname: string, root: string) {
  return pathname === root || pathname.startsWith(`${root}/`);
}

export function getIosMobileTab(pathname: string): IosMobileTab | null {
  if (["/dashboard", "/wellness", "/hydration", "/sleep-recovery", "/habits", "/supplements", "/daily-fit-tasks"].some((root) => within(pathname, root))) return "today";
  if (getTrainNavigationTarget(pathname)) return "train";
  if (["/calories", "/my-meal-plan", "/my-recipes"].some((root) => within(pathname, root))) return "eat";
  if (["/progress", "/personal-records"].some((root) => within(pathname, root))) return "progress";
  return null;
}
