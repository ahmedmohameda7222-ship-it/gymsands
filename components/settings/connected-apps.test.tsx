// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ owner: "owner-a" as string | undefined, fetch: vi.fn(), toast: vi.fn(), endpoint: "" }));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ user: mock.owner ? { id: mock.owner } : null, session: mock.owner ? { access_token: `test-${mock.owner}` } : null }) }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: mock.toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => ({ dialog: null, ask: vi.fn() }) }));
vi.mock("@/lib/env", () => ({ env: { get plaivraMcpServerUrl() { return mock.endpoint; } } }));
vi.mock("@/services/database/ai-permissions", () => ({ getAiPermissionSettingsWithStatus: vi.fn(async () => ({ config: null, status: { state: "none" } })) }));

import { ChatGptActivityCard, ChatGptConnectionStatusHero, ChatGptSetupCard, ChatGptSetupFlow, ConnectionStatusCard } from "./connected-apps";

const connected = { id: "fixture", scopes: [], is_active: true, created_at: "2026-01-01T10:00:00Z", last_used_at: null, revoked_at: null };
const activity = { id: "fixture", timestamp: connected.created_at, action: "Fixture activity", status: "allowed", category: "read", summary: "Fixture summary", connectionLabel: "ChatGPT" };
const response = (data: unknown, ok = true) => ({ ok, json: async () => data });
let host: HTMLDivElement;
let root: Root;
const render = (Page: React.ComponentType) => act(async () => { root.render(<Page />); });
const refresh = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Refresh"))!;
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mock.owner = "owner-a"; mock.endpoint = ""; mock.fetch.mockReset(); mock.toast.mockReset();
  vi.stubGlobal("fetch", mock.fetch);
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

for (const [label, Page] of [["hero", ChatGptConnectionStatusHero], ["status", ConnectionStatusCard]] as const) {
  describe(label, () => {
    it("distinguishes malformed responses from a verified empty connection list", async () => {
      mock.fetch.mockResolvedValueOnce(response({})); await render(Page);
      expect(host.textContent).toContain("Connection unknown");
      expect(host.textContent).not.toContain("Not connected");
      mock.fetch.mockResolvedValueOnce(response({ connections: [] }));
      await act(async () => refresh().click());
      expect(host.textContent).toContain("Not connected");
      expect(host.querySelector('[role="alert"]')).toBeNull();
    });
    it("ignores a previous account's late connection response", async () => {
      const old = deferred(); mock.fetch.mockReturnValueOnce(old.promise); await render(Page);
      mock.owner = "owner-b"; mock.fetch.mockResolvedValueOnce(response({ connections: [] })); await render(Page);
      await act(async () => old.resolve(response({ connections: [connected] })));
      expect(host.textContent).toContain("Not connected");
      expect(host.querySelector("[data-ios-connection-dates]")).toBeNull();
    });
  });
}

it("clears old activity when refresh fails and never claims an empty history", async () => {
  mock.fetch.mockResolvedValueOnce(response({ activities: [activity] })); await render(ChatGptActivityCard);
  expect(host.textContent).toContain(activity.action);
  mock.fetch.mockResolvedValueOnce(response({ error: "Offline" }, false)); await act(async () => refresh().click());
  expect(host.textContent).not.toContain(activity.action);
  expect(host.textContent).not.toContain("No ChatGPT activity has been recorded yet.");
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});

it("rejects malformed activity and ignores late responses across accounts", async () => {
  mock.fetch.mockResolvedValueOnce(response({})); await render(ChatGptActivityCard);
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  const old = deferred(); mock.fetch.mockReturnValueOnce(old.promise); await act(async () => refresh().click());
  mock.owner = "owner-b"; mock.fetch.mockResolvedValueOnce(response({ activities: [] })); await render(ChatGptActivityCard);
  await act(async () => old.resolve(response({ activities: [activity] })));
  expect(host.textContent).not.toContain(activity.action);
  expect(host.textContent).toContain("No ChatGPT activity has been recorded yet.");
});

for (const [Page, name] of [[ChatGptSetupCard, "Continue connection"], [ChatGptSetupFlow, "Open ChatGPT"]] as const) {
  it(`${name} is disabled when the deployment endpoint is unavailable`, async () => {
    mock.fetch.mockResolvedValue(response({ connections: [] })); await render(Page);
    const setup = host.querySelector("[data-ios-connection-setup]")!;
    expect(setup.querySelector("a")).toBeNull();
    expect([...setup.querySelectorAll("button")].find(button => button.textContent?.includes(name))?.disabled).toBe(true);
    mock.endpoint = "https://example.invalid/mcp"; await render(Page);
    expect(setup.querySelector("a")?.textContent).toContain(name);
  });
}
