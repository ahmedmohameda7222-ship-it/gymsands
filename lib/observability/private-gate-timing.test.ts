import { describe, expect, it } from "vitest";
import { createPrivateGateTiming } from "./private-gate-timing";

describe("private gate timing", () => {
  it("measures a direct document boot from document start once", () => {
    const observe = createPrivateGateTiming();
    expect(observe("loading", "/dashboard", 400, "/dashboard")).toBeNull();
    expect(observe("render", "/dashboard", 950, "/dashboard")).toEqual({ name: "APP_BOOT", value: 950 });
    expect(observe("render", "/progress", 1100, "/dashboard")).toBeNull();
  });
  it("excludes time spent on a public login page before private gate entry", () => {
    const observe = createPrivateGateTiming();
    expect(observe("loading", "/dashboard", 45_000, "/login")).toBeNull();
    expect(observe("render", "/dashboard", 45_250, "/login")).toEqual({ name: "PRIVATE_GATE_READY", value: 250 });
  });
  it("does not mistake return from same-path login redirect for cold boot", () => {
    const observe = createPrivateGateTiming();
    observe("loading", "/dashboard", 500, "/dashboard");
    observe("redirect", "/dashboard", 650, "/dashboard");
    observe("loading", "/dashboard", 20_000, "/dashboard");
    expect(observe("render", "/dashboard", 20_550, "/dashboard")).toEqual({ name: "PRIVATE_GATE_READY", value: 550 });
  });
  it("excludes manual retry wait and metrics with no navigation entry", () => {
    const observe = createPrivateGateTiming();
    observe("loading", "/dashboard", 100, null);
    observe("bootstrap-error", "/dashboard", 500, null);
    observe("loading", "/dashboard", 7000, null);
    expect(observe("render", "/dashboard", 7200, null)).toEqual({ name: "PRIVATE_GATE_READY", value: 200 });
  });
});
