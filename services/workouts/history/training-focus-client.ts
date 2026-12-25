"use client";

import { env } from "@/lib/env";
import { supabase } from "@/lib/supabase/client";
import type { Phase3SessionAnalysisContract } from "@/lib/train/muscle-intelligence/session-analysis-contract";

function isTrainingFocusPayload(value: unknown): value is Phase3SessionAnalysisContract {
  return Boolean(value && typeof value === "object" && "snapshotId" in value && "effectiveCompleteness" in value && "analysis" in value);
}

export async function getWorkoutHistoryTrainingFocus(
  sessionId: string,
  options: { accessToken?: string | null; signal?: AbortSignal } = {},
): Promise<Phase3SessionAnalysisContract> {
  const currentSession = !options.accessToken && supabase ? await supabase.auth.getSession() : null;
  const accessToken = options.accessToken || currentSession?.data.session?.access_token || (env.useMockAuth ? "plaivra-local-qa" : "");
  options.signal?.throwIfAborted();
  if (!accessToken) throw new Error("Please sign in again.");
  const response = await fetch(`/api/workouts/sessions/${encodeURIComponent(sessionId)}/muscle-analysis?mode=completed`, {
    cache: "no-store",
    signal: options.signal,
    credentials: "same-origin",
    headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isTrainingFocusPayload(payload)) throw new Error("Workout History training focus could not load.");
  return payload;
}
