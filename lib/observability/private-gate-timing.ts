import type { PrivateRouteGateDecision } from "@/lib/auth/private-route-gate";

export type PrivateGateMetric = {
  name: "APP_BOOT" | "PRIVATE_GATE_READY";
  value: number;
};

/** One successful sample per document. Exclude public dwell and manual recovery waits. */
export function createPrivateGateTiming() {
  let reported = false;
  let coldPossible = true;
  let startedAt: number | null = null;
  let startedPath: string | null = null;

  return (
    kind: PrivateRouteGateDecision["kind"],
    path: string,
    now: number,
    documentPath: string | null,
  ): PrivateGateMetric | null => {
    if (reported || !Number.isFinite(now) || now < 0) return null;
    if (kind !== "loading" && kind !== "render") {
      // A redirect, restriction or error can involve unbounded time outside the gate.
      coldPossible = false;
      startedAt = null;
      startedPath = null;
      return null;
    }
    if (startedAt === null || startedPath !== path) {
      if (startedPath !== null && startedPath !== path) coldPossible = false;
      startedAt = now;
      startedPath = path;
      if (documentPath !== path) coldPossible = false;
    }
    if (kind !== "render") return null;
    reported = true;
    if (coldPossible && documentPath === path) return { name: "APP_BOOT", value: now };
    return { name: "PRIVATE_GATE_READY", value: Math.max(0, now - startedAt) };
  };
}
