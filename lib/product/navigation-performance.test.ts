import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("Navigation performance contracts", () => {
  it("does not conceal destination content during route entry motion", () => {
    const source = readFileSync("components/layout/app-shell.tsx", "utf8");
    expect(source).not.toMatch(/initial=\{reduceRouteMotion[^\n]*opacity: 0[, }]/);
  });
  it("keeps the existing private route visible while pending feedback avoids the measured global fallback regression", () => {
    expect(existsSync("app/(private)/loading.tsx")).toBe(false);
    expect(readFileSync("components/layout/app-shell.tsx", "utf8")).toContain("<RouteLinkLabel");
    expect(readFileSync("components/layout/mobile-floating-nav.tsx", "utf8")).toContain("<RouteLinkLabel");
  });
});
