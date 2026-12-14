// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  settings: { userId: "fixture-user", workoutReminders: false, mealReminders: false },
  updateSettings: vi.fn(),
  saveError: null as string | null,
  isSavingSettings: false,
}));
vi.mock("@/lib/settings/user-settings-context", () => ({
  useUserSettings: () => ({ ...mock, isLoadingSettings: false }),
}));
vi.mock("@/lib/i18n/use-translation", () => ({
  useTranslation: () => ({ t: (key: string) => key, language: "en", dir: "ltr" }),
}));
vi.mock("@/components/settings/settings-page-shell", () => ({
  SettingsPageShell: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

import RemindersPage from "@/app/(private)/settings/reminders/page";
import { SettingsToggleRow } from "./settings-toggle-row";

let host: HTMLDivElement;
let root: Root;
function toggles() { return [...host.querySelectorAll<HTMLButtonElement>("[data-ios-settings-toggle-row]")]; }
function controls() { return [...host.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("[data-ios-settings-toggle-row], select")]; }
function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function renderPage() { await act(async () => { root.render(<RemindersPage />); }); }

beforeEach(() => {
  mock.updateSettings.mockReset();
  mock.saveError = null;
  mock.isSavingSettings = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe("Reminder settings save state", () => {
  it("blocks concurrent changes and only confirms a successful save", async () => {
    const request = deferred();
    mock.updateSettings.mockReturnValueOnce(request.promise);
    await renderPage();
    await act(async () => { toggles()[0].click(); toggles()[1].click(); });
    expect(mock.updateSettings).toHaveBeenCalledTimes(1);
    expect(mock.updateSettings).toHaveBeenCalledWith({ workoutReminders: true });
    expect(controls()).toHaveLength(17);
    expect(controls().every(control => control.disabled)).toBe(true);
    expect(host.querySelector('[role="status"]')?.textContent).toBe("common.savingSettings");
    await act(async () => request.resolve(mock.settings));
    expect(controls().every(control => !control.disabled)).toBe(true);
    expect(host.querySelector('[role="status"]')?.textContent).toBe("common.savedAccount");
  });

  it("reports a failed save, keeps the provider value and permits retry", async () => {
    mock.updateSettings.mockRejectedValueOnce(new Error("Offline"));
    await renderPage();
    await act(async () => toggles()[0].click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("common.saveFailed");
    expect(toggles()[0].getAttribute("aria-pressed")).toBe("false");
    expect(controls().every(control => !control.disabled)).toBe(true);
    mock.updateSettings.mockResolvedValueOnce(mock.settings);
    await act(async () => toggles()[0].click());
    expect(mock.updateSettings).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toBe("common.savedAccount");
  });

  it("does not write default values while authoritative settings are unavailable", async () => {
    mock.saveError = "Load failed";
    await renderPage();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("common.settingsLoadFailed");
    expect(controls().every(control => control.disabled)).toBe(true);
    await act(async () => toggles()[0].click());
    expect(mock.updateSettings).not.toHaveBeenCalled();
  });

  it("retains uncontrolled behavior for existing toggle callers", async () => {
    const change = vi.fn();
    await act(async () => root.render(<SettingsToggleRow label="Legacy" defaultOn={false} onChange={change} />));
    await act(async () => toggles()[0].click());
    expect(change).toHaveBeenCalledWith(true);
    expect(toggles()[0].getAttribute("aria-pressed")).toBe("true");
  });
});
