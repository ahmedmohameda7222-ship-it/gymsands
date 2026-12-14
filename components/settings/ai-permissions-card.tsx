"use client";

import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { AlertCircle, Ban, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, RefreshCcw, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toaster";
import {
  getAiPermissionSettingsWithStatus,
  saveAiPermissionSettings,
  getDefaultAiPermissionConfig,
  configToScopes,
  type AiPermissionConfig,
  ALL_AI_PERMISSION_SECTIONS
} from "@/services/database/ai-permissions";
import { AI_PERMISSION_SECTION_DETAILS, FULL_ACCESS_WARNING } from "@/lib/mcp/permission-presentation";
import { userSafeError } from "@/lib/error-formatting";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { InlineFeedback } from "@/components/motion";

const permissionExamples: Record<string, string> = {
  workouts: "Example: Review today’s workout or save an approved set change.",
  nutrition: "Example: Review today’s food log or add an approved meal.",
  meal_plans: "Example: Suggest a cheaper meal and save only the version you approve.",
  hydration: "Example: Check today’s water progress or log an amount you confirm.",
  wellness: "Example: Review saved readiness or update a habit you approve.",
  progress: "Example: Summarize progress or save a measurement you provide.",
  profile: "Example: Use your goals to tailor advice or update an approved preference.",
  settings: "Example: Review targets or save an approved target change."
};

export function AiPermissionsCard() {
  const { user } = useAuth();
  return <AiPermissionsEditor key={user?.id ?? "signed-out"} userId={user?.id} />;
}

function AiPermissionsEditor({ userId }: { userId?: string }) {
  const { toast } = useToast();
  const { dialog: confirmDialog, ask: confirmAsk } = useConfirm();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [config, setConfig] = useState<AiPermissionConfig>(() => getDefaultAiPermissionConfig());
  const [hasSavedSettings, setHasSavedSettings] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const requestId = useRef(0);
  const mounted = useRef(false);
  const ready = useRef(false);
  const pending = useRef(false);

  const loadData = useCallback(async () => {
    if (!mounted.current || pending.current) return;
    const request = ++requestId.current;
    ready.current = false;
    setHasSavedSettings(false);
    setSavedAt(null);
    setSaveError("");
    if (!userId) {
      setIsLoading(false);
      setLoadError("Sign in again to load your AI permission settings.");
      return;
    }
    setIsLoading(true);
    setLoadError("");
    try {
      const result = await getAiPermissionSettingsWithStatus(userId);
      if (requestId.current !== request) return;
      if (result.status.state === "failed") {
        setLoadError(result.status.message);
        setConfig(getDefaultAiPermissionConfig());
        return;
      }
      if (result.status.state === "loaded" && !result.config) throw new Error("Unverified permission configuration");
      setConfig(result.config ?? getDefaultAiPermissionConfig());
      setHasSavedSettings(result.status.state === "loaded");
      ready.current = true;
    } catch {
      if (requestId.current !== request) return;
      setConfig(getDefaultAiPermissionConfig());
      setLoadError("Plaivra could not confirm your saved AI permissions. Retry before making changes.");
    } finally {
      if (requestId.current === request) setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    mounted.current = true;
    void loadData();
    return () => { mounted.current = false; ready.current = false; requestId.current += 1; };
  }, [loadData]);

  function canModify(request = requestId.current) {
    return mounted.current && ready.current && !pending.current && requestId.current === request;
  }

  async function handleSave() {
    if (!userId || !canModify() || loadError) return;
    pending.current = true;
    const request = ++requestId.current;
    setIsSaving(true);
    setSaveError("");
    setSavedAt(null);
    try {
      const saved = await saveAiPermissionSettings(userId, config);
      if (requestId.current !== request) return;
      const expectedScopes = configToScopes(config).sort();
      if (!saved || saved.user_id !== userId || saved.access_mode !== config.accessMode ||
          !Array.isArray(saved.scopes) || JSON.stringify([...saved.scopes].sort()) !== JSON.stringify(expectedScopes)) {
        ready.current = false;
        setHasSavedSettings(false);
        setLoadError("The saved permissions could not be verified. Reload permission settings before making another change.");
        return;
      }
      toast({ title: "AI Permissions saved", description: "Your AI access settings have been updated." });
      setHasSavedSettings(true);
      setSavedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    } catch (error) {
      if (requestId.current !== request) return;
      const message = userSafeError(error);
      setSaveError(message);
      toast({ title: "Could not save", description: message });
    } finally {
      pending.current = false;
      if (requestId.current === request) setIsSaving(false);
    }
  }

  function updateDraft(request: number, update: (current: AiPermissionConfig) => AiPermissionConfig) {
    if (!canModify(request)) return;
    setConfig(update);
    setSavedAt(null);
    setSaveError("");
  }

  function selectFullAccess() {
    if (config.accessMode === "full" || !canModify()) return;
    const request = requestId.current;
    confirmAsk({
      title: "Grant ChatGPT access to all Plaivra areas?",
      description:
        "This lets ChatGPT view and change every supported Plaivra area through authorized tools. You can revoke or narrow access later.",
      confirmLabel: "Grant full access",
      onConfirm: () => updateDraft(request, (current) => ({ ...current, accessMode: "full" }))
    });
  }

  function selectCustomAccess() {
    updateDraft(requestId.current, (current) => ({ ...current, accessMode: "custom" }));
  }

  function toggleRead(section: (typeof ALL_AI_PERMISSION_SECTIONS)[number]) {
    if (!canModify()) return;
    const request = requestId.current;
    const enabled = config.sections[section].read;
    const apply = () => updateDraft(request, (current) => current.accessMode !== "custom" || current.sections[section].read !== enabled ? current : ({
      ...current,
      sections: {
        ...current.sections,
        [section]: enabled ? { read: false, write: false } : { ...current.sections[section], read: true }
      }
    }));
    if (!enabled) return apply();
    confirmAsk({
      title: `Remove ChatGPT read access for ${AI_PERMISSION_SECTION_DETAILS[section].label}?`,
      description: "ChatGPT will no longer be able to view this section. Write access will also be removed.",
      confirmLabel: "Remove access",
      variant: "destructive",
      onConfirm: apply
    });
  }

  function toggleWrite(section: (typeof ALL_AI_PERMISSION_SECTIONS)[number]) {
    if (!canModify()) return;
    const request = requestId.current;
    const enabled = config.sections[section].write;
    const apply = () => updateDraft(request, (current) => current.accessMode !== "custom" || current.sections[section].write !== enabled ? current : ({
      ...current,
      sections: {
        ...current.sections,
        [section]: enabled
          ? { ...current.sections[section], write: false }
          : { read: true, write: true }
      }
    }));
    if (!enabled) return apply();
    confirmAsk({
      title: `Remove ChatGPT write access for ${AI_PERMISSION_SECTION_DETAILS[section].label}?`,
      description: "ChatGPT will no longer be able to save changes in this section. Read access will remain enabled.",
      confirmLabel: "Remove write access",
      variant: "destructive",
      onConfirm: apply
    });
  }

  const summary = useMemo(() => {
    const labels = ALL_AI_PERMISSION_SECTIONS.map((section) => ({ section, label: AI_PERMISSION_SECTION_DETAILS[section].label }));
    if (config.accessMode === "full") return { view: labels.map((item) => item.label), change: labels.map((item) => item.label), denied: [] as string[] };
    return {
      view: labels.filter(({ section }) => config.sections[section].read).map((item) => item.label),
      change: labels.filter(({ section }) => config.sections[section].write).map((item) => item.label),
      denied: labels.filter(({ section }) => !config.sections[section].read && !config.sections[section].write).map((item) => item.label)
    };
  }, [config]);
  const controlsDisabled = Boolean(loadError) || isSaving;

  if (isLoading) {
    return (
      <Card data-ios-connection-permissions className="border-border/70">
        <CardContent className="flex items-center gap-3 py-6">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <p role="status" className="text-sm text-muted-foreground">Loading AI permissions...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <Card data-ios-connection-permissions className="border-border/70">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-5 w-5 text-primary" /> AI Permissions
          </CardTitle>
          <CardDescription>Choose what ChatGPT can see or change after you connect Plaivra. Nothing is shared until you save a choice.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-sm leading-6 text-muted-foreground">
            <p className="font-semibold text-foreground">
              {loadError
                ? "Permission state could not be confirmed"
                : hasSavedSettings
                  ? "Saved permission choices loaded"
                  : "No saved permission choices yet"}
            </p>
            <p className="mt-1">
              {loadError
                ? "Plaivra is not assuming these defaults are your saved choices. Retry before saving any permission changes."
                : hasSavedSettings
                  ? "These choices control what ChatGPT may view or change after you connect it."
                  : "Choose and save permissions before relying on a ChatGPT connection."}
            </p>
            {loadError ? (
              <Button type="button" variant="outline" onClick={() => void loadData()} disabled={isLoading} className="mt-3 min-h-12 w-full sm:w-auto">
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />} Retry permission load
              </Button>
            ) : null}
          </div>
          {loadError ? (
            <div role="alert" className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{loadError}</p>
            </div>
          ) : null}
          {/* Mode selection */}
          <div className="grid gap-3">
            <button
              type="button"
              onClick={selectFullAccess}
              aria-pressed={config.accessMode === "full"}
              disabled={controlsDisabled}
              className={`flex min-h-12 items-start gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                config?.accessMode === "full"
                  ? "border-primary bg-primary/10 text-primary shadow-soft"
                  : "bg-card text-foreground hover:border-primary/40 hover:bg-muted/45"
              }`}
            >
              <div className="mt-0.5">
                {config?.accessMode === "full" ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                ) : (
                  <div className="h-5 w-5 rounded-full border-2 border-muted-foreground" />
                )}
              </div>
              <div>
                <p className="font-semibold">All Plaivra areas</p>
                <p className={`mt-1 text-sm leading-6 ${config.accessMode === "full" ? "text-foreground" : "text-muted-foreground"}`}>
                  {FULL_ACCESS_WARNING}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={selectCustomAccess}
              aria-pressed={config.accessMode === "custom"}
              disabled={controlsDisabled}
              className={`flex min-h-12 items-start gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                config?.accessMode === "custom"
                  ? "border-primary bg-primary/10 text-primary shadow-soft"
                  : "bg-card text-foreground hover:border-primary/40 hover:bg-muted/45"
              }`}
            >
              <div className="mt-0.5">
                {config?.accessMode === "custom" ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                ) : (
                  <div className="h-5 w-5 rounded-full border-2 border-muted-foreground" />
                )}
              </div>
              <div>
                <p className="font-semibold">Choose specific areas</p>
                <p className={`mt-1 text-sm leading-6 ${config.accessMode === "custom" ? "text-foreground" : "text-muted-foreground"}`}>
                  Choose only the areas and actions needed for how you use ChatGPT.
                </p>
              </div>
            </button>
          </div>

{/* Custom section toggles */}
{config.accessMode === "custom" ? (
  <div className="space-y-3">
    <div className="grid gap-3 rounded-[16px] border border-border/70 bg-muted/20 p-4 sm:grid-cols-2">
      <div className="flex gap-3">
        <Eye className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <p className="font-semibold text-foreground">View only</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            ChatGPT can read this area and suggest changes in chat, but cannot save changes.
          </p>
        </div>
      </div>
      <div className="flex gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <p className="font-semibold text-foreground">Change</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            ChatGPT can save changes you explicitly request in chat. Change automatically includes View for that area only.
          </p>
        </div>
      </div>
    </div>

    <div className="grid gap-3 sm:grid-cols-3" aria-label="Selected permission summary">
      <PermissionSummary title="Can view" values={summary.view} icon={<Eye className="h-4 w-4" />} />
      <PermissionSummary title="Can change" values={summary.change} icon={<KeyRound className="h-4 w-4" />} />
      <PermissionSummary title="Not allowed" values={summary.denied} icon={<Ban className="h-4 w-4" />} />
    </div>
              <p className="text-sm font-semibold text-foreground">Choose what ChatGPT can do</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {ALL_AI_PERMISSION_SECTIONS.map((section) => {
                  const perms = config.sections[section];
                  const details = AI_PERMISSION_SECTION_DETAILS[section];
                  return (
                    <div key={section} data-ios-permission-area className="rounded-2xl border bg-card p-4 space-y-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold">{details.label}</p>
                          {details.sensitive ? <p className="mt-1 text-xs font-medium text-amber-700">Contains sensitive fitness or wellness data</p> : null}
                        </div>
                        <div data-ios-permission-actions className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => toggleRead(section)}
                            aria-pressed={perms.read}
                            aria-label={`${details.label}: View ${perms.read ? "ON" : "OFF"}`}
                            disabled={controlsDisabled}
                            className={`inline-flex min-h-12 items-center gap-1 rounded-xl border-2 px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                              perms.read
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-muted text-foreground"
                            }`}
                          >
                            {perms.read ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                            View {perms.read ? "ON" : "OFF"}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWrite(section)}
                            aria-pressed={perms.write}
                            aria-label={`${details.label}: Change ${perms.write ? "ON" : "OFF"}`}
                            disabled={controlsDisabled}
                            className={`inline-flex min-h-12 items-center gap-1 rounded-xl border-2 px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                              perms.write
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-muted text-foreground"
                            }`}
                          >
                            <KeyRound className="h-3 w-3" />
                            Change {perms.write ? "ON" : "OFF"}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1 text-xs leading-5 text-muted-foreground">
                        <p><span className="font-semibold text-foreground">View:</span> {details.readDescription}</p>
                        <p><span className="font-semibold text-foreground">Make changes:</span> {details.writeDescription}</p>
                      </div>
                      <p className="rounded-[10px] bg-muted/50 p-2 text-xs leading-5 text-foreground">{permissionExamples[section]}</p>
                      {perms.write ? (
                        <p className="text-xs text-muted-foreground">To make changes, ChatGPT also needs to view this area.</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Trust message */}
          <p className="text-sm text-muted-foreground">
            You can change these choices at any time. ChatGPT cannot use a Plaivra area unless you have allowed it here.
          </p>

          {!hasSavedSettings ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Review and save your choices before connecting ChatGPT. If you change them later, reconnect ChatGPT so the new choices take effect.
            </p>
          ) : null}

          <InlineFeedback
            message={saveError}
            variant="error"
            onClose={() => setSaveError("")}
          />
          <InlineFeedback
            message={savedAt ? `Permissions saved at ${savedAt}. Reconnect ChatGPT after changing permissions so the connection uses the latest choices.` : ""}
            onClose={() => setSavedAt(null)}
          />

          {/* Save button */}
          <div className="flex justify-end">
            <Button onClick={() => void handleSave()} disabled={isSaving || Boolean(loadError)} className="min-h-12 w-full sm:w-auto">
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {isSaving ? "Saving..." : loadError ? "Retry before saving" : "Save permissions"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PermissionSummary({ title, values, icon }: { title: string; values: string[]; icon: ReactNode }) {
  return (
    <div className="rounded-[14px] border border-border/70 bg-card p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">{icon}{title}</p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{values.length ? values.join(", ") : "None"}</p>
    </div>
  );
}
