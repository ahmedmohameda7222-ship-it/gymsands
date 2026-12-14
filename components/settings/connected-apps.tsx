"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertCircle, Bot, ExternalLink, Link2, Loader2, RefreshCcw, Shield, Trash2 } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toaster";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { InlineFeedback } from "@/components/motion";
import { env } from "@/lib/env";
import type { PublicMcpActivity } from "@/lib/mcp/activity";
import { getAiPermissionSettingsWithStatus } from "@/services/database/ai-permissions";

type ChatGptConnection = {
  id: string;
  scopes: string[];
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

function readConnections(data: unknown): ChatGptConnection[] {
  const rows = (data as { connections?: unknown } | null)?.connections;
  if (!Array.isArray(rows) || !rows.every((row): row is ChatGptConnection => row &&
    typeof row.id === "string" && typeof row.is_active === "boolean" &&
    Array.isArray(row.scopes) && row.scopes.every((scope: unknown) => typeof scope === "string") &&
    typeof row.created_at === "string" && (row.last_used_at === null || typeof row.last_used_at === "string") &&
    (row.revoked_at === null || typeof row.revoked_at === "string"))) {
    throw new Error("ChatGPT connection status could not be verified.");
  }
  return rows;
}

function readActivities(data: unknown): PublicMcpActivity[] {
  const rows = (data as { activities?: unknown } | null)?.activities;
  if (!Array.isArray(rows) || !rows.every((row): row is PublicMcpActivity => row &&
    typeof row.id === "string" && typeof row.timestamp === "string" && typeof row.action === "string" &&
    ["allowed", "denied", "failed"].includes(row.status) && ["read", "write", "destructive"].includes(row.category) &&
    typeof row.summary === "string" && row.connectionLabel === "ChatGPT")) {
    throw new Error("ChatGPT activity could not be verified.");
  }
  return rows;
}

function getConnectionStatus(connections: ChatGptConnection[]) {
  return connections.find((connection) => connection.is_active && !connection.revoked_at) ?? connections[0] ?? null;
}

function formatConnectionDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Never";
}

function statusBadgeVariant(state: "success" | "warning" | "error" | "neutral") {
  if (state === "success") return "success";
  if (state === "warning") return "warning";
  if (state === "error") return "destructive";
  return "outline";
}

export function ChatGptConnectionStatusHero() {
  const { session, user } = useAuth();
  return <ConnectionStatusHeroBody key={`${user?.id ?? "signed-out"}:${session?.access_token ?? ""}`} accessToken={session?.access_token} userId={user?.id} />;
}

function ConnectionStatusHeroBody({ accessToken, userId }: { accessToken?: string; userId?: string }) {
  const [isLoading, setIsLoading] = useState(true);
  const [connection, setConnection] = useState<{ label: string; state: "success" | "warning" | "error" | "neutral" }>({ label: "Checking connection", state: "neutral" });
  const [permission, setPermission] = useState<{ label: string; state: "success" | "warning" | "error" | "neutral" }>({ label: "Checking permissions", state: "neutral" });
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const loadStatus = useCallback(async () => {
    const request = ++requestId.current;
    setIsLoading(true);
    setError("");
    setConnection({ label: "Checking connection", state: "neutral" });
    setPermission({ label: "Checking permissions", state: "neutral" });
    let nextError = "";

    try {
      if (!accessToken) {
        setConnection({ label: "Sign in required", state: "error" });
      } else {
        const response = await fetch("/api/mcp/connections", {
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          cache: "no-store"
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error ?? "ChatGPT connection status could not be loaded.");
        if (requestId.current !== request) return;
        const currentConnection = getConnectionStatus(readConnections(data));
        const connected = Boolean(currentConnection?.is_active && !currentConnection.revoked_at);
        setConnection({ label: connected ? "Connected" : "Not connected", state: connected ? "success" : "warning" });
      }
    } catch (loadError) {
      if (requestId.current !== request) return;
      const message = loadError instanceof Error ? loadError.message : "ChatGPT connection status could not be loaded.";
      nextError = message;
      setConnection({ label: "Connection unknown", state: "error" });
    }

    try {
      if (!userId) {
        setPermission({ label: "Sign in required", state: "error" });
      } else {
        const result = await getAiPermissionSettingsWithStatus(userId);
        if (requestId.current !== request) return;
        if (result.status.state === "failed") {
          setPermission({ label: "Permissions unknown", state: "error" });
          nextError ||= result.status.message;
        } else if (result.status.state === "none") {
          setPermission({ label: "No saved permissions", state: "warning" });
        } else {
          setPermission({ label: result.config?.accessMode === "full" ? "Full access saved" : "Custom permissions saved", state: "success" });
        }
      }
    } catch (loadError) {
      if (requestId.current !== request) return;
      const message = loadError instanceof Error ? loadError.message : "AI permission status could not be loaded.";
      nextError ||= message;
      setPermission({ label: "Permissions unknown", state: "error" });
    } finally {
      if (requestId.current === request) { setError(nextError); setIsLoading(false); }
    }
  }, [accessToken, userId]);

  useEffect(() => { void loadStatus(); return () => { requestId.current += 1; }; }, [loadStatus]);

  return (
    <Card data-ios-connection-hero className="border-primary/25 bg-primary/5">
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="flex items-center gap-2 font-semibold text-foreground"><Shield className="h-5 w-5 text-primary" /> ChatGPT connection status</p>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              ChatGPT can use only the Plaivra areas and tool actions you allow. Successful tool changes appear directly in Plaivra for tracking and correction.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => void loadStatus()} disabled={isLoading} className="min-h-12 w-full sm:w-auto">
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />} Refresh
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatusBox title="Connection" label={connection.label} state={connection.state} />
          <StatusBox title="Permissions" label={permission.label} state={permission.state} />
        </div>
        {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
        <ul className="grid gap-2 text-sm text-foreground sm:grid-cols-3">
          <li className="rounded-[12px] border bg-card p-3"><span className="font-semibold">Task-specific context</span><span className="mt-1 block text-muted-foreground">Only the context needed for the requested job.</span></li>
          <li className="rounded-[12px] border bg-card p-3"><span className="font-semibold">Scope control</span><span className="mt-1 block text-muted-foreground">Limit ChatGPT by Plaivra area and action.</span></li>
          <li className="rounded-[12px] border bg-card p-3"><span className="font-semibold">Revoke anytime</span><span className="mt-1 block text-muted-foreground">Disconnect below to stop existing ChatGPT access.</span></li>
        </ul>
      </CardContent>
    </Card>
  );
}

function StatusBox({ title, label, state }: { title: string; label: string; state: "success" | "warning" | "error" | "neutral" }) {
  return (
    <div className="rounded-[12px] border bg-card p-3">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <Badge data-ios-connection-badge className="mt-2" variant={statusBadgeVariant(state)}>{label}</Badge>
    </div>
  );
}

const CHATGPT_DEVELOPER_APP_NAME = "Plaivra";
const CHATGPT_DEVELOPER_APP_DESCRIPTION =
  "Use Plaivra to create, store, track, and update personalized workouts, meal plans, nutrition, hydration, wellness, and progress.";

type DeveloperSetupValueProps = {
  label: string;
  value: string;
  copyLabel: string;
  onCopy: (value: string, successTitle: string) => void;
  code?: boolean;
};

function DeveloperSetupValue({ label, value, copyLabel, onCopy, code = false }: DeveloperSetupValueProps) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <p className={`mt-1 select-text break-words text-sm leading-6 text-muted-foreground ${code ? "font-mono text-xs sm:text-sm" : ""}`}>
          {value}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full shrink-0 sm:w-auto"
        aria-label={`Copy ${label}`}
        onClick={() => onCopy(value, copyLabel)}
      >
        Copy
      </Button>
    </div>
  );
}

export function TemporaryChatGptDeveloperSetupCard() {
  const { toast } = useToast();
  const mcpServerUrl = env.plaivraMcpServerUrl.trim();
  const hasMcpServerUrl = Boolean(mcpServerUrl);

  async function copyValue(value: string, successTitle: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(value);
      toast({ title: successTitle, variant: "success" });
    } catch {
      toast({
        title: "Copy failed",
        description: "Select the value and copy it manually.",
        variant: "error"
      });
    }
  }

  return (
    <Card data-ios-connection-manual className="border-primary/25 bg-primary/5">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="h-5 w-5 text-primary" /> Manual ChatGPT setup
          </CardTitle>
          <Badge variant="outline">Temporary</Badge>
        </div>
        <CardDescription>
          Plaivra is awaiting publication in ChatGPT. Use these values to create a developer-mode app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <DeveloperSetupValue
          label="App name"
          value={CHATGPT_DEVELOPER_APP_NAME}
          copyLabel="App name copied"
          onCopy={(value, successTitle) => void copyValue(value, successTitle)}
        />
        <DeveloperSetupValue
          label="Description"
          value={CHATGPT_DEVELOPER_APP_DESCRIPTION}
          copyLabel="Description copied"
          onCopy={(value, successTitle) => void copyValue(value, successTitle)}
        />
        {hasMcpServerUrl ? (
          <DeveloperSetupValue
            label="MCP server URL"
            value={mcpServerUrl}
            copyLabel="MCP server URL copied"
            onCopy={(value, successTitle) => void copyValue(value, successTitle)}
            code
          />
        ) : (
          <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">MCP server URL</p>
              <p className="mt-1 text-sm leading-6 text-destructive" role="alert">
                The public Plaivra MCP server URL is not configured.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full shrink-0 sm:w-auto"
              aria-label="Copy MCP server URL"
              disabled
            >
              Copy
            </Button>
          </div>
        )}
        <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto">
          <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" /> Open ChatGPT plugins
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}

export function ChatGptSetupCard() {
  const connectionConfigured = Boolean(env.plaivraMcpServerUrl.trim());
  return (
    <Card data-ios-connection-setup className="border-border/70">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Bot className="h-5 w-5 text-primary" /> Connect Plaivra to ChatGPT</CardTitle>
        <CardDescription>Save task-specific permissions in Plaivra, then connect from ChatGPT using OAuth. Plaivra never asks you to copy access tokens or client identifiers.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!connectionConfigured ? <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">ChatGPT connection is not available in this deployment because the public connection endpoint is not configured.</p> : null}
        {connectionConfigured ? (
          <Button asChild className="min-h-12 w-full sm:w-auto"><Link href="/settings/connections/chatgpt"><ExternalLink className="h-4 w-4" /> Continue connection</Link></Button>
        ) : <Button type="button" className="min-h-12 w-full sm:w-auto" disabled><ExternalLink className="h-4 w-4" /> Continue connection</Button>}
      </CardContent>
    </Card>
  );
}

export function ConnectionStatusCard() {
  const { session, user } = useAuth();
  return <ConnectionStatusBody key={`${user?.id ?? "signed-out"}:${session?.access_token ?? ""}`} accessToken={session?.access_token} />;
}

function ConnectionStatusBody({ accessToken }: { accessToken?: string }) {
  const { toast } = useToast();
  const { dialog: confirmDialog, ask: confirmAsk } = useConfirm();
  const [connections, setConnections] = useState<ChatGptConnection[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState<{ type: "info" | "error"; message: string } | null>(null);

  const requestId = useRef(0);
  const busy = useRef(false);
  const mounted = useRef(false);
  const authHeaders = useCallback(() => ({ Authorization: `Bearer ${accessToken ?? ""}`, "Content-Type": "application/json" }), [accessToken]);
  const loadConnections = useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requestId.current;
    setIsLoading(true);
    setConnections([]);
    setLoadError("");
    if (!accessToken) {
      setConnections([]);
      setLoadError("Sign in again to check your ChatGPT connection.");
      setIsLoading(false);
      return;
    }
    try {
      const response = await fetch("/api/mcp/connections", { headers: authHeaders(), cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error ?? "ChatGPT connection status could not be loaded.");
      if (requestId.current === request) setConnections(readConnections(data));
    } catch (error) {
      if (requestId.current === request) setLoadError(error instanceof Error ? error.message : "ChatGPT connection status could not be loaded.");
    } finally {
      if (requestId.current === request) setIsLoading(false);
    }
  }, [authHeaders, accessToken]);

  useEffect(() => {
    mounted.current = true;
    void loadConnections();
    return () => { mounted.current = false; requestId.current += 1; };
  }, [loadConnections]);

  async function revokeConnection() {
    if (!accessToken || !mounted.current || !isConnected || isLoading || loadError || busy.current) return;
    busy.current = true;
    setIsBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/mcp/connections", { method: "DELETE", headers: authHeaders() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.ok !== true) throw new Error(data?.error ?? "Revocation could not be confirmed. Please try again.");
      if (!mounted.current) return;
      await loadConnections();
      if (!mounted.current) return;
      const message = "Existing access tokens no longer work. Reconnect from ChatGPT when you are ready.";
      setFeedback({ type: "info", message });
      toast({ title: "ChatGPT access revoked", description: message });
    } catch (error) {
      if (mounted.current) setFeedback({ type: "error", message: error instanceof Error ? error.message : "Could not revoke connection. Please try again." });
    } finally {
      busy.current = false;
      if (mounted.current) setIsBusy(false);
    }
  }

  function requestRevoke() {
    if (!isConnected || isLoading || loadError || busy.current) return;
    const request = requestId.current;
    confirmAsk({
      title: "Revoke ChatGPT access?",
      description: "Existing ChatGPT access tokens will stop working. Your Plaivra account, plans, logs, and progress data will not be deleted.",
      confirmLabel: "Revoke access",
      variant: "destructive",
      onConfirm: () => { if (requestId.current === request) void revokeConnection(); }
    });
  }

  const currentConnection = !isLoading && !loadError ? getConnectionStatus(connections) : null;
  const isConnected = Boolean(currentConnection?.is_active && !currentConnection.revoked_at);

  return (
    <>
      {confirmDialog}
      <Card data-ios-connection-status className="border-border/70">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><CardTitle className="flex items-center gap-2 text-base"><Link2 className="h-5 w-5 text-primary" /> Connection status</CardTitle><CardDescription>Recent ChatGPT connections for this Plaivra account.</CardDescription></div>
            <Button type="button" variant="outline" onClick={() => void loadConnections()} disabled={isLoading || isBusy} className="min-h-12 w-full sm:w-auto">{isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />} Refresh</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <InlineFeedback message={feedback?.message} variant={feedback?.type === "error" ? "error" : "info"} onClose={() => setFeedback(null)} />
          {loadError ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{loadError}</p> : null}
          <div className="rounded-md border border-border/70 bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-foreground">{isLoading ? "Checking connection..." : loadError ? "Connection unknown" : isConnected ? "Connected" : "Not connected"}</p><Badge variant={loadError ? "destructive" : isConnected ? "success" : "outline"}>{isLoading ? "Loading" : loadError ? "Unknown" : isConnected ? "Connected" : "Not connected"}</Badge></div>
            {!isLoading && !loadError && currentConnection ? <div data-ios-connection-dates className="mt-3 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2"><p>Created: {formatConnectionDate(currentConnection.created_at)}</p><p>Last used: {formatConnectionDate(currentConnection.last_used_at)}</p></div> : null}
          </div>
          <Button type="button" variant="destructive" onClick={requestRevoke} disabled={!isConnected || isBusy || isLoading} className="min-h-12 w-full sm:w-auto">{isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{isBusy ? "Revoking..." : "Revoke connection"}</Button>
          <p className="text-xs leading-5 text-muted-foreground">Revoking stops ChatGPT access immediately. It does not delete your Plaivra account, plans, logs, or progress data.</p>
        </CardContent>
      </Card>
    </>
  );
}

export function ChatGptSetupFlow() {
  const connectionConfigured = Boolean(env.plaivraMcpServerUrl.trim());
  return (
    <div className="space-y-4">
      <Card data-ios-connection-setup className="border-primary/25 bg-primary/5">
        <CardHeader><CardTitle>Connect from ChatGPT</CardTitle><CardDescription>Plaivra uses OAuth and task-specific permissions. Connection credentials are exchanged by the authorized services, not copied by the user.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <ol className="ms-5 list-decimal space-y-2 text-sm leading-6 text-muted-foreground">
            <li>Save the minimum Plaivra permissions needed for your first task.</li>
            <li>Open ChatGPT and select the Plaivra app when it is available to your account.</li>
            <li>Complete the Plaivra OAuth consent screen, then ask ChatGPT to use a Plaivra tool.</li>
            <li>Return to Plaivra to track, edit, or correct the tool-confirmed result.</li>
          </ol>
          {!connectionConfigured ? <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">The public Plaivra connection endpoint is not configured for this deployment.</p> : null}
          {connectionConfigured ? <Button asChild className="min-h-12 w-full sm:w-auto"><a href="https://chatgpt.com/" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> Open ChatGPT</a></Button> : <Button type="button" disabled className="min-h-12 w-full sm:w-auto"><ExternalLink className="h-4 w-4" /> Open ChatGPT</Button>}
        </CardContent>
      </Card>
      <ConnectionStatusCard />
    </div>
  );
}

export function ChatGptActivityCard() {
  const { session, user } = useAuth();
  return <ChatGptActivityBody key={`${user?.id ?? "signed-out"}:${session?.access_token ?? ""}`} accessToken={session?.access_token} />;
}

function ChatGptActivityBody({ accessToken }: { accessToken?: string }) {
  const [activities, setActivities] = useState<PublicMcpActivity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const loadActivity = useCallback(async () => {
    const request = ++requestId.current;
    setActivities([]);
    setError("");
    if (!accessToken) { setError("Sign in again to check ChatGPT activity."); setIsLoading(false); return; }
    setIsLoading(true);
    try {
      const response = await fetch("/api/mcp/activity", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error ?? "ChatGPT activity could not be loaded.");
      if (requestId.current === request) setActivities(readActivities(data));
    } catch (loadError) {
      if (requestId.current === request) setError(loadError instanceof Error ? loadError.message : "ChatGPT activity could not be loaded.");
    } finally {
      if (requestId.current === request) setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { void loadActivity(); return () => { requestId.current += 1; }; }, [loadActivity]);

  return (
    <Card data-ios-connection-activity className="border-border/70">
      <CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div><CardTitle className="flex items-center gap-2 text-base"><Activity className="h-5 w-5 text-primary" /> Recent ChatGPT activity</CardTitle><CardDescription>What ChatGPT was allowed or unable to do in Plaivra.</CardDescription></div><Button type="button" variant="outline" onClick={() => void loadActivity()} disabled={isLoading} className="min-h-12 w-full sm:w-auto">{isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />} Refresh</Button></div></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs leading-5 text-muted-foreground">Private request details, sign-in details, notes, and body measurements are never shown here.</p>
        {error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
        {!isLoading && !error && activities.length === 0 ? <p className="text-sm text-muted-foreground">No ChatGPT activity has been recorded yet.</p> : null}
        {!isLoading && !error ? activities.map((activity) => (
          <div key={activity.id} data-ios-connection-activity-row className="rounded-xl border border-border/70 bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{activity.action}</p><div data-ios-connection-activity-badges className="flex gap-2"><Badge variant="outline">{activity.category}</Badge><Badge variant={activity.status === "allowed" ? "success" : activity.status === "denied" ? "warning" : "destructive"}>{activity.status}</Badge></div></div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{activity.summary}</p>
            <p className="mt-1 text-xs text-muted-foreground">{activity.connectionLabel} · {formatConnectionDate(activity.timestamp)}</p>
          </div>
        )) : null}
      </CardContent>
    </Card>
  );
}

export function ConnectedApps() {
  return (
    <div className="space-y-4">
      {env.manualChatGptSetupEnabled ? <TemporaryChatGptDeveloperSetupCard /> : <ChatGptSetupCard />}
      <ConnectionStatusCard />
      <ChatGptActivityCard />
    </div>
  );
}
