// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  profile: { id: "owner-a", full_name: "Saved User", email: "qa@example.invalid" },
  update: vi.fn(),
  refresh: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ profile: mock.profile, refreshProfile: mock.refresh }) }));
vi.mock("@/services/database/profile", () => ({ updateProfile: mock.update }));
vi.mock("@/components/ui/toaster", () => ({ useToast: () => ({ toast: mock.toast }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }));

import ProfilePage from "@/app/(private)/profile/page";

let host: HTMLDivElement;
let root: Root;
const render = () => act(async () => { root.render(<ProfilePage />); });
const field = () => host.querySelector<HTMLInputElement>("#profile-name")!;
const form = () => host.querySelector<HTMLFormElement>("[data-ios-profile-editor]")!;
const identity = () => host.querySelector("[data-ios-profile-name]")?.textContent;
const alert = () => host.querySelector('[role="alert"]')?.textContent;
function change(value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new Event("input", { bubbles: true }));
}
function submit() { form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }
function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mock.profile = { id: "owner-a", full_name: "Saved User", email: "qa@example.invalid" };
  mock.update.mockReset();
  mock.refresh.mockReset().mockResolvedValue(undefined);
  mock.toast.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe("Profile identity and form state", () => {
  it("keeps the confirmed identity until a successful save refresh", async () => {
    await render();
    await act(async () => change("Draft Name"));
    expect(identity()).toBe("Saved User");
    const request = deferred();
    mock.update.mockReturnValueOnce(request.promise);
    mock.refresh.mockImplementationOnce(async () => { mock.profile = { ...mock.profile, full_name: "Draft Name" }; });
    await act(async () => { submit(); submit(); });
    expect(mock.update).toHaveBeenCalledTimes(1);
    expect(mock.update).toHaveBeenCalledWith("owner-a", { fullName: "Draft Name" });
    expect(field().disabled).toBe(true);
    expect(form().getAttribute("aria-busy")).toBe("true");
    await act(async () => request.resolve(mock.profile));
    await render();
    expect(identity()).toBe("Draft Name");
    expect(field().disabled).toBe(false);
    expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Profile saved" }));
  });

  it("retains the unsaved value and announces a failed save", async () => {
    mock.update.mockRejectedValueOnce(new Error("Offline"));
    await render();
    await act(async () => change("Draft Name"));
    await act(async () => submit());
    expect(identity()).toBe("Saved User");
    expect(field().value).toBe("Draft Name");
    expect(field().disabled).toBe(false);
    expect(alert()).toContain("Profile update failed");
    expect(field().getAttribute("aria-describedby")).toBe("profile-save-error");
    expect(mock.toast).not.toHaveBeenCalled();
  });

  it("focuses and names an invalid input without calling the service", async () => {
    await render();
    await act(async () => change("X"));
    await act(async () => submit());
    expect(mock.update).not.toHaveBeenCalled();
    expect(alert()).toContain("at least two characters");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field());
  });

  it("discards a draft when the account changes even if the saved name is equal", async () => {
    await render();
    await act(async () => change("Previous account draft"));
    mock.profile = { ...mock.profile, id: "owner-b" };
    await render();
    expect(field().value).toBe("Saved User");
  });

  it("ignores a previous account save failure after an account switch", async () => {
    const request = deferred();
    mock.update.mockReturnValueOnce(request.promise);
    await render();
    await act(async () => change("Previous account draft"));
    await act(async () => submit());
    mock.profile = { id: "owner-b", full_name: "New Account", email: "other@example.invalid" };
    await render();
    await act(async () => request.reject(new Error("Old account error")));
    expect(identity()).toBe("New Account");
    expect(field().value).toBe("New Account");
    expect(alert()).toBeUndefined();
    expect(mock.toast).not.toHaveBeenCalled();
  });

  it("distinguishes confirmed persistence from a failed profile refresh", async () => {
    mock.update.mockResolvedValueOnce(mock.profile);
    mock.refresh.mockRejectedValueOnce(new Error("Refresh failed"));
    await render();
    await act(async () => change("Draft Name"));
    await act(async () => submit());
    expect(alert()).toContain("Your name was saved, but the profile could not be refreshed");
    expect(field().value).toBe("Draft Name");
    expect(mock.toast).not.toHaveBeenCalled();
  });
});
