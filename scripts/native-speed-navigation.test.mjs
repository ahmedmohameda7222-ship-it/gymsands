import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("private shell never gates route content behind a pathname-keyed fade", () => {
  const shell = source("components/layout/app-shell.tsx");
  assert.doesNotMatch(shell, /key=\{detailSubtreeAnimationKey\(pathname\)\}/);
  assert.doesNotMatch(shell, /initial=\{reduceRouteMotion/);
  assert.match(shell, /data-ios-route-content=/);
  assert.match(shell, /isWorkoutSessionRoute/);
});

test("navigation shows immediate pressed and router-owned pending feedback", () => {
  const nav = source("components/layout/mobile-floating-nav.tsx");
  const shell = source("components/layout/app-shell.tsx");
  const feedback = source("components/layout/navigation-feedback.tsx");
  assert.match(nav, /active:bg-primary\/10/);
  assert.match(nav, /<NavigationPendingHint\s*\/>/);
  assert.match(shell, /<NavigationPendingHint\s*\/>/);
  assert.match(feedback, /useLinkStatus\(\)/);
  assert.match(nav, /aria-current=\{active \? "page" : undefined\}/);
  assert.doesNotMatch(nav, /prefetch=\{true\}/);
});

test("private route has a lightweight accessible loading boundary", () => {
  const url = new URL("../app/(private)/loading.tsx", import.meta.url);
  assert.ok(existsSync(url));
  const fallback = readFileSync(url, "utf8");
  assert.match(fallback, /aria-busy="true"/);
  assert.match(fallback, /data-private-route-loading/);
  assert.doesNotMatch(fallback, /supabase|fetch\(|framer-motion|animate-pulse/);
});
