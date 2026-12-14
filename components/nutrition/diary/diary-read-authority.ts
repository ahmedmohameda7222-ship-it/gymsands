import type { DiaryProjection } from "@/services/nutrition-v1/server/diary";

export type DiaryReadEvent =
  | { date: string; status: "loading" | "failed" | "unauthorized" }
  | { date: string; status: "loaded"; projection: DiaryProjection };

export function canonicalDiaryHref(query: string, date: string) {
  const params = new URLSearchParams(query);
  params.set("date", date);
  return `/calories?${params.toString()}`;
}

// One mounted owner owns this authority. Never persist or share private projections.
export function createDiaryReadAuthority(transport: typeof fetch = fetch) {
  let scope: { date: string; token: string } | null = null;
  let active: { controller: AbortController; promise: Promise<void> } | null = null;

  function cancel() {
    const previous = active;
    active = null;
    previous?.controller.abort();
  }

  function deactivate() {
    scope = null;
    cancel();
  }

  return {
    activate(date: string, token?: string) {
      if (scope?.date === date && scope.token === token) return;
      deactivate();
      if (token) scope = { date, token };
    },
    deactivate,
    isActiveDate(date: string) { return scope?.date === date; },
    read(date: string, publish: (event: DiaryReadEvent) => void, force = false): Promise<void> {
      if (!scope || scope.date !== date) return Promise.resolve();
      if (active && !force) return active.promise;
      cancel();
      const token = scope.token;
      const controller = new AbortController();
      const request = { controller, promise: Promise.resolve() };
      active = request;
      const isCurrent = () => active === request && !controller.signal.aborted;
      publish({ date, status: "loading" });
      request.promise = (async () => {
        try {
          const response = await transport(`/api/nutrition/v1/diary?date=${encodeURIComponent(date)}`, {
            headers: { Authorization: `Bearer ${token}` },
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.status === 401 || response.status === 403) {
            if (isCurrent()) publish({ date, status: "unauthorized" });
            return;
          }
          if (!response.ok) throw new Error("Diary request failed.");
          const projection = await response.json() as DiaryProjection;
          if (projection?.date !== date) throw new Error("Diary response date mismatch.");
          if (isCurrent()) publish({ date, status: "loaded", projection });
        } catch {
          if (isCurrent()) publish({ date, status: "failed" });
        } finally {
          if (isCurrent()) active = null;
        }
      })();
      return request.promise;
    },
  };
}
