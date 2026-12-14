// Only fixed mobile destinations are measured. Never retain the source URL,
// search parameters, user identifiers, or a full navigation history.
const targets = new Set(["/dashboard", "/my-workout/plans", "/calories", "/progress"]);
export const MAX_MOBILE_ROUTE_COMMIT_MS = 15_000;

export function isMobileRouteCommitTarget(value: unknown): value is string {
  return typeof value === "string" && targets.has(value);
}

export function createMobileRouteCommitTracker() {
  let pending: { route: string; startedAt: number } | null = null;
  return {
    begin(from: string, target: string, now: number) {
      pending = isMobileRouteCommitTarget(target) && from !== target && Number.isFinite(now)
        ? { route: target, startedAt: now } : null;
    },
    cancel() { pending = null; },
    commit(route: string, now: number, visible = true) {
      const sample = pending;
      pending = null;
      if (!sample || !visible || route !== sample.route) return null;
      const value = now - sample.startedAt;
      if (!Number.isFinite(value) || value < 0 || value > MAX_MOBILE_ROUTE_COMMIT_MS) return null;
      return { route: sample.route, value };
    },
  };
}
