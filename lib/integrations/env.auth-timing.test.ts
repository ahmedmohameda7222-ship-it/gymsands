import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  maybeSingle: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.from,
  }),
}));

import { requireUser } from "@/lib/integrations/env";

describe("protected API authentication performance telemetry", () => {
  let now = 0;
  let info: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    now = 0;
    vi.clearAllMocks();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    info = vi.spyOn(console, "info").mockImplementation(() => {});
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.getUser.mockImplementation(async () => {
      now += 350;
      return { data: { user: { id: "11111111-1111-4111-8111-111111111111", email: "private@example.test" } }, error: null };
    });
    mocks.maybeSingle.mockImplementation(async () => {
      now += 250;
      return { data: { state: "active" }, error: null };
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const request = () => new Request("https://example.test/api/private?secret=hidden", {
    headers: { authorization: "Bearer mock-secret" },
  });

  it("records separate slow stages without identities, tokens, or request URLs", async () => {
    const result = await requireUser(request());
    expect(result).toHaveProperty("user.id", "11111111-1111-4111-8111-111111111111");
    const logs = [...info.mock.calls, ...warn.mock.calls].flat().map(String);
    expect(logs).toHaveLength(1);
    expect(JSON.parse(logs[0]!)).toMatchObject({
      event: "protected_api_auth_slow",
      auth_duration_ms: 350,
      account_state_duration_ms: 250,
      total_duration_ms: 600,
      outcome: "success",
    });
    expect(logs.join(" ")).not.toMatch(/11111111|private@example|mock-secret|example\.test|hidden/);
  });

  it("does not cache verified identity or account access; blocked state still rejects", async () => {
    await requireUser(request());
    mocks.maybeSingle.mockImplementationOnce(async () => {
      now += 250;
      return { data: { state: "disabled" }, error: null };
    });
    const result = await requireUser(request());
    expect(result).toHaveProperty("status", 403);
    expect(mocks.getUser).toHaveBeenCalledTimes(2);
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(2);
    expect(mocks.eq).toHaveBeenLastCalledWith("user_id", "11111111-1111-4111-8111-111111111111");
    const logs = [...info.mock.calls, ...warn.mock.calls].flat().map(String);
    expect(logs.map((line) => JSON.parse(line).outcome)).toContain("rejected");
  });

  it("does not log ordinary fast requests", async () => {
    mocks.getUser.mockImplementationOnce(async () => {
      now += 10;
      return { data: { user: { id: "11111111-1111-4111-8111-111111111111" } }, error: null };
    });
    mocks.maybeSingle.mockImplementationOnce(async () => {
      now += 15;
      return { data: null, error: null };
    });
    await requireUser(request());
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
