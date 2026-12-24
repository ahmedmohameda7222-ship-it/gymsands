"use client";

import { useEffect } from "react";
import { useReportWebVitals } from "next/web-vitals";

import {
  performanceReportingEnabled,
  reportPrivateGateMetric,
  reportWebVitalMetric,
} from "@/lib/observability/performance-metric";

import { createPrivateGateTiming } from "@/lib/observability/private-gate-timing";
import type { PrivateRouteGateDecision } from "@/lib/auth/private-route-gate";

const observeGate = createPrivateGateTiming();

export function PerformanceReporter() {
  useReportWebVitals(reportWebVitalMetric);
  return null;
}

/** Track the first successful protected gate, distinct from public document dwell. */
export function usePrivateGatePerformance(kind: PrivateRouteGateDecision["kind"], pathname: string) {
  useEffect(() => {
    if (!performanceReportingEnabled() || typeof performance === "undefined") return;
    const entry = performance.getEntriesByType("navigation")[0];
    let documentPath: string | null = null;
    try {
      if (entry?.name) documentPath = new URL(entry.name).pathname;
    } catch {
      // An unavailable or invalid navigation entry is not a cold boot sample.
    }
    const metric = observeGate(kind, pathname, performance.now(), documentPath);
    if (metric) reportPrivateGateMetric(metric);
  }, [kind, pathname]);
}
