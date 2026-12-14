// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ token: "qa-session-a" as string | undefined }));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ session: auth.token ? { access_token: auth.token } : null }),
}));
vi.mock("@/components/settings/settings-page-shell", () => ({
  SettingsPageShell: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));
vi.mock("@/components/motion", () => ({ InlineFeedback: () => null }));

import SubscriptionPage from "@/app/(private)/settings/subscription/page";

const entitlement = { capability_key: "qa.capability", state: "active", source_provider: "stripe", access_active: true };
const emptyText = "No paid entitlement is recorded";
const response = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, json: async () => body });
function deferred() {
  let resolve!: (value: ReturnType<typeof response>) => void;
  const promise = new Promise<ReturnType<typeof response>>(done => { resolve = done; });
  return { promise, resolve };
}
let root: Root;
let host: HTMLDivElement;
const request = vi.fn();
const render = () => act(async () => { root.render(<SubscriptionPage />); });
function button(name: string) {
  return [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.includes(name));
}

beforeEach(() => {
  auth.token = "qa-session-a";
  request.mockReset();
  vi.stubGlobal("fetch", request);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Subscription access authority", () => {
  it("does not assert empty access on a failed request and permits retry", async () => {
    request.mockResolvedValueOnce(response({ error: "Entitlements unavailable" }, 503));
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Entitlements unavailable");
    expect(host.textContent).not.toContain(emptyText);
    expect(button("Manage billing")).toBeUndefined();
    request.mockResolvedValueOnce(response({ entitlements: [] }));
    await act(async () => button("Refresh access")?.click());
    expect(host.textContent).toContain(emptyText);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([null, {}, { entitlements: [null] }, { entitlements: [{ capability_key: "invalid" }] }])("rejects malformed success payload %j", async (body) => {
    request.mockResolvedValueOnce(response(body));
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Subscription access could not be verified.");
    expect(host.textContent).not.toContain(emptyText);
    expect(button("Manage billing")).toBeUndefined();
  });

  it("hides prior access during refresh and after a failed refresh", async () => {
    request.mockResolvedValueOnce(response({ entitlements: [entitlement] }));
    await render();
    expect(host.textContent).toContain("qa.capability");
    expect(button("Manage billing")).toBeDefined();
    const pending = deferred();
    request.mockReturnValueOnce(pending.promise);
    await act(async () => button("Refresh access")?.click());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Verifying");
    expect(host.textContent).not.toContain("qa.capability");
    expect(button("Manage billing")).toBeUndefined();
    await act(async () => pending.resolve(response({ error: "Refresh failed" }, 503)));
    expect(host.textContent).not.toContain("qa.capability");
    expect(host.textContent).not.toContain(emptyText);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Refresh failed");
  });

  it("aborts a previous session request and ignores its late success", async () => {
    const old = deferred();
    request.mockReturnValueOnce(old.promise);
    await render();
    const oldSignal = request.mock.calls[0][1].signal as AbortSignal;
    auth.token = "qa-session-b";
    request.mockResolvedValueOnce(response({ entitlements: [] }));
    await render();
    expect(oldSignal.aborted).toBe(true);
    await act(async () => old.resolve(response({ entitlements: [entitlement] })));
    expect(host.textContent).toContain(emptyText);
    expect(host.textContent).not.toContain("qa.capability");
    expect(button("Manage billing")).toBeUndefined();
  });

  it("does not expose previous access after sign out", async () => {
    request.mockResolvedValueOnce(response({ entitlements: [entitlement] }));
    await render();
    auth.token = undefined;
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Sign in again");
    expect(host.textContent).not.toContain("qa.capability");
    expect(host.textContent).not.toContain(emptyText);
    expect(button("Manage billing")).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
