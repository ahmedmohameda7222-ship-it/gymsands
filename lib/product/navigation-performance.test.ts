import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("Navigation performance contracts", () => {
  it("does not conceal destination content during route entry motion", () => {
    const source = readFileSync("components/layout/app-shell.tsx", "utf8");
    expect(source).not.toMatch(/initial=\{reduceRouteMotion[^\n]*opacity: 0[, }]/);
  });
  it("provides an immediate private route loading boundary", () => {
    expect(readFileSync("app/(private)/loading.tsx", "utf8")).toContain("CardGridSkeleton");
  });
});
