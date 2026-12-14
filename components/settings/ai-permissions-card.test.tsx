// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  user: { id: "owner-a" } as { id: string } | null,
  load: vi.fn(), save: vi.fn(), toast: vi.fn(), confirm: vi.fn()
}));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ user: mock.user }) }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: mock.toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => ({ dialog: null, ask: mock.confirm }) }));
vi.mock("@/lib/supabase/client", () => ({ supabase: null }));
vi.mock("@/services/database/ai-permissions", async original => ({
  ...await original<typeof import("@/services/database/ai-permissions")>(),
  getAiPermissionSettingsWithStatus: mock.load,
  saveAiPermissionSettings: mock.save
}));
vi.mock("@/components/motion", () => ({ InlineFeedback: ({ message }: { message?: string }) => message ? <p>{message}</p> : null }));

import { AiPermissionsCard } from "./ai-permissions-card";
import { configToScopes, getDefaultAiPermissionConfig, type AiPermissionConfig } from "@/services/database/ai-permissions";

const empty = { config: null, status: { state: "none" } };
const savedRow = (owner: string, config: AiPermissionConfig) => ({ user_id: owner, access_mode: config.accessMode, scopes: configToScopes(config) });
let host: HTMLDivElement;
let root: Root;
const render = () => act(async () => { root.render(<AiPermissionsCard />); });
function button(name: string) {
  const node = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.getAttribute("aria-label") === name || button.textContent?.trim().startsWith(name));
  if (!node) throw new Error("Missing button: " + name);
  return node;
}
function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function ready() { mock.load.mockResolvedValueOnce(empty); await render(); }

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mock.user = { id: "owner-a" };
  for (const fn of [mock.load, mock.save, mock.toast, mock.confirm]) fn.mockReset();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe("Permission editor ownership and persistence", () => {
  it("keeps drafts when the auth provider refreshes the same user", async () => {
    await ready();
    await act(async () => button("Workouts: Change OFF").click());
    mock.user = { id: "owner-a" }; await render();
    expect(mock.load).toHaveBeenCalledTimes(1);
    expect(button("Workouts: Change ON").getAttribute("aria-pressed")).toBe("true");
    expect(button("Workouts: View ON").getAttribute("aria-pressed")).toBe("true");
  });

  it("ignores a late permission read from the previous account", async () => {
    const old = deferred(); mock.load.mockReturnValueOnce(old.promise); await render();
    mock.user = { id: "owner-b" }; mock.load.mockResolvedValueOnce(empty); await render();
    await act(async () => old.resolve({ config: { ...getDefaultAiPermissionConfig(), accessMode: "full" }, status: { state: "loaded" } }));
    expect(button("Choose specific areas").getAttribute("aria-pressed")).toBe("true");
    expect(button("All Plaivra areas").getAttribute("aria-pressed")).toBe("false");
  });

  it("serializes saves and requires the returned owner, mode and scopes to match", async () => {
    await ready(); await act(async () => button("Workouts: Change OFF").click());
    const request = deferred(); mock.save.mockReturnValueOnce(request.promise);
    await act(async () => { const save = button("Save permissions"); save.click(); save.click(); });
    expect(mock.save).toHaveBeenCalledTimes(1);
    const [owner, config] = mock.save.mock.calls[0] as [string, AiPermissionConfig];
    expect(owner).toBe("owner-a"); expect(configToScopes(config)).toEqual(["plaivra.workouts.read", "plaivra.workouts.write"]);
    await act(async () => request.resolve(savedRow(owner, config)));
    expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "AI Permissions saved" }));
  });

  it.each([null, { user_id: "owner-b", access_mode: "custom", scopes: [] }, { user_id: "owner-a", access_mode: "full", scopes: [] }, { user_id: "owner-a", access_mode: "custom", scopes: ["plaivra.workouts.read"] }])("does not claim persistence from an unverified response %j", async row => {
    await ready(); mock.save.mockResolvedValueOnce(row); await act(async () => button("Save permissions").click());
    expect(mock.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "AI Permissions saved" }));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("could not be verified");
    expect(button("Retry before saving").disabled).toBe(true);
    mock.load.mockResolvedValueOnce(empty); await act(async () => button("Retry permission load").click());
    expect(button("Save permissions").disabled).toBe(false);
  });

  it("invalidates an old account's confirmation and save result", async () => {
    await ready(); await act(async () => button("All Plaivra areas").click());
    const confirm = mock.confirm.mock.calls[0][0].onConfirm;
    const request = deferred(); mock.save.mockReturnValueOnce(request.promise);
    await act(async () => button("Save permissions").click());
    mock.user = { id: "owner-b" }; mock.load.mockResolvedValueOnce(empty); await render();
    await act(async () => { confirm(); request.resolve(savedRow("owner-a", getDefaultAiPermissionConfig())); });
    expect(mock.toast).not.toHaveBeenCalled();
    expect(button("Choose specific areas").getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps write-implies-read and discards a confirmation made before a save", async () => {
    await ready(); await act(async () => button("Workouts: Change OFF").click());
    expect(button("Workouts: View ON").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("Workouts: View ON").click());
    const confirm = mock.confirm.mock.calls[0][0].onConfirm;
    const request = deferred(); mock.save.mockReturnValueOnce(request.promise);
    await act(async () => button("Save permissions").click());
    const [owner, config] = mock.save.mock.calls[0] as [string, AiPermissionConfig];
    await act(async () => { confirm(); request.resolve(savedRow(owner, config)); });
    expect(button("Workouts: Change ON").getAttribute("aria-pressed")).toBe("true");
    expect(button("Workouts: View ON").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("Workouts: View ON").click());
    await act(async () => mock.confirm.mock.calls.at(-1)![0].onConfirm());
    expect(button("Workouts: Change OFF").getAttribute("aria-pressed")).toBe("false");
    expect(button("Workouts: View OFF").getAttribute("aria-pressed")).toBe("false");
  });
});
