"use client";

import { useEffect, useRef, useState } from "react";
import { CreditCard, ExternalLink, Loader2, RefreshCcw, ShieldCheck } from "lucide-react";
import { SettingsPageShell } from "@/components/settings/settings-page-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { InlineFeedback } from "@/components/motion";
import { useAuth } from "@/components/auth/auth-provider";

type EntitlementRow = {
  capability_key: string;
  state: string;
  source_provider: string | null;
  access_active: boolean;
};

type AccessResult = { token: string; revision: number } & (
  | { status: "ready"; entitlements: EntitlementRow[] }
  | { status: "error"; message: string }
);

function isEntitlementRow(value: unknown): value is EntitlementRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<EntitlementRow>;
  return typeof row.capability_key === "string" && typeof row.state === "string" &&
    (row.source_provider === null || typeof row.source_provider === "string") &&
    typeof row.access_active === "boolean";
}

export default function SubscriptionSettingsPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<AccessResult | null>(null);
  const [portalState, setPortalState] = useState<{ token: string; status: "opening" | "error"; message?: string } | null>(null);
  const portalRequest = useRef<AbortController | null>(null);
  // Only a response for the current session and refresh can describe access.
  const current = result?.token === accessToken && result?.revision === revision ? result : null;
  const isLoading = Boolean(accessToken && !current);
  const entitlements = current?.status === "ready" ? current.entitlements : [];
  const accessError = !accessToken ? "Sign in again to verify subscription access." : current?.status === "error" ? current.message : null;
  const currentPortal = portalState?.token === accessToken ? portalState : null;
  const isOpeningPortal = currentPortal?.status === "opening";

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    const token = accessToken;
    async function load() {
      try {
        const response = await fetch("/api/billing/entitlements", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Subscription access could not be loaded.");
        if (!Array.isArray(data?.entitlements) || !data.entitlements.every(isEntitlementRow)) {
          throw new Error("Subscription access could not be verified.");
        }
        if (!controller.signal.aborted) setResult({ token, revision, status: "ready", entitlements: data.entitlements });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ token, revision, status: "error", message: error instanceof Error ? error.message : "Subscription access could not be loaded." });
      }
    }
    void load();
    return () => controller.abort();
  }, [accessToken, revision]);

  useEffect(() => () => {
    portalRequest.current?.abort();
    portalRequest.current = null;
  }, [accessToken]);

  async function openPortal() {
    if (!accessToken || current?.status !== "ready" || !entitlements.length || portalRequest.current) return;
    const token = accessToken;
    const controller = new AbortController();
    portalRequest.current = controller;
    setPortalState({ token, status: "opening" });
    try {
      const response = await fetch("/api/billing/stripe/portal", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.portal_url) throw new Error(data.error ?? "Billing portal is unavailable.");
      if (!controller.signal.aborted) window.location.assign(data.portal_url);
    } catch (error) {
      if (!controller.signal.aborted) setPortalState({ token, status: "error", message: error instanceof Error ? error.message : "Billing portal is unavailable." });
    } finally {
      if (portalRequest.current === controller) portalRequest.current = null;
    }
  }

  return (
    <SettingsPageShell title="Subscription" description="Provider-neutral access, billing recovery, and account-linked entitlements.">
      <Card className="border-primary/25 bg-primary/5">
        <CardContent className="space-y-3 p-4 sm:p-5">
          <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary" /> Paid launch is not configured</p>
          <p className="text-sm leading-6 text-muted-foreground">Plaivra does not publish a price or paid capability until the owner approves the offering. Checkout stays disabled until that decision is recorded and a provider offering is configured.</p>
        </CardContent>
      </Card>

      <Card data-ios-subscription-access>
        <CardHeader>
          <CardTitle className="text-base">Current access</CardTitle>
          <CardDescription>Capabilities are decided by Plaivra entitlements, not raw Stripe, StoreKit, or Play status.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? <p className="flex min-h-12 items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Verifying account-linked access...</p> : null}
          {current?.status === "ready" && entitlements.length === 0 ? <p className="rounded-2xl bg-muted/50 p-4 text-sm leading-6 text-muted-foreground">No paid entitlement is recorded. Core account history, privacy controls, data export, and existing records remain accessible.</p> : null}
          {accessError ? <p role="alert" className="rounded-2xl border border-destructive/30 p-4 text-sm leading-6 text-destructive">{accessError}</p> : null}
          {entitlements.length > 0 ? <div data-ios-entitlement-list className="space-y-2">{entitlements.map((entitlement) => (
            <div key={entitlement.capability_key} data-ios-entitlement-row className="flex min-h-14 flex-col justify-center rounded-2xl border p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div><p className="font-semibold"><bdi>{entitlement.capability_key}</bdi></p><p className="text-xs text-muted-foreground">{entitlement.source_provider ?? "Plaivra"}</p></div>
              <p className="mt-1 text-sm font-semibold sm:mt-0">{entitlement.state.replaceAll("_", " ")}</p>
            </div>
          ))}</div> : null}
          <div data-ios-entitlement-actions className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button type="button" variant="outline" className="min-h-12" disabled={!accessToken || isLoading || isOpeningPortal} onClick={() => { setPortalState(null); setRevision(value => value + 1); }}><RefreshCcw className="h-4 w-4" /> Refresh access</Button>
            {entitlements.length ? <Button type="button" className="min-h-12" disabled={isOpeningPortal} onClick={() => void openPortal()}>{isOpeningPortal ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />} Manage billing</Button> : null}
          </div>
          <InlineFeedback message={currentPortal?.status === "error" ? currentPortal.message : ""} variant="error" onClose={() => setPortalState(null)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><CreditCard className="h-5 w-5 text-primary" /> Provider recovery</CardTitle>
          <CardDescription>Stripe web subscriptions can use the portal after an account is linked. StoreKit and Play restoration remain native-platform contracts; no native Plaivra app is represented as available.</CardDescription>
        </CardHeader>
        <CardContent><p className="text-sm leading-6 text-muted-foreground">Refunds, chargebacks, expiry, grace periods, cancellations, and revocations reduce into the same Plaivra entitlement states. Payment credentials are never collected through ChatGPT or MCP.</p></CardContent>
      </Card>
    </SettingsPageShell>
  );
}
