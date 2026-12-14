import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createMobileRouteCommitTracker } from "../lib/observability/mobile-route-commit.ts";

const fixture = () => createMobileRouteCommitTracker();
test("accepted mobile navigation measures the matching route commit only once", () => {
  const t = fixture();
  t.begin("/dashboard", "/calories", 100);
  assert.deepEqual(t.commit("/calories", 190), { route: "/calories", value: 90 });
  assert.equal(t.commit("/calories", 200), null);
});
test("rapid taps supersede previous target; unexpected commits invalidate", () => {
  const t = fixture();
  t.begin("/dashboard", "/calories", 100);
  t.begin("/dashboard", "/progress", 120);
  assert.equal(t.commit("/calories", 150), null);
  assert.equal(t.commit("/progress", 160), null);
  t.begin("/calories", "/progress", 170);
  assert.deepEqual(t.commit("/progress", 190), { route: "/progress", value: 20 });
});
test("same route, private identifiers and query parameters are never tracked", () => {
  const t = fixture();
  for (const target of ["/dashboard", "/calories?date=2026-12-14", "/workouts/private-name", "https://example.com/progress"]) {
    t.begin("/dashboard", target, 100);
    assert.equal(t.commit(target, 110), null);
  }
});
test("cancelled, expired, backwards clock and hidden samples are discarded", () => {
  const t = fixture();
  t.begin("/dashboard", "/calories", 100); t.cancel();
  assert.equal(t.commit("/calories", 110), null);
  t.begin("/dashboard", "/calories", 100);
  assert.equal(t.commit("/calories", 15101), null);
  t.begin("/dashboard", "/calories", 100);
  assert.equal(t.commit("/calories", 99), null);
  t.begin("/dashboard", "/calories", 100);
  assert.equal(t.commit("/calories", 110, false), null);
});
test("navigation telemetry is wired to accepted link navigation and committed shell, not pointer down", () => {
  const nav = readFileSync(new URL("../components/layout/mobile-floating-nav.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../components/layout/app-shell.tsx", import.meta.url), "utf8");
  const metric = readFileSync(new URL("../lib/observability/performance-metric.ts", import.meta.url), "utf8");
  assert.match(nav, /onNavigate=\{\(\) => beginMobileRouteNavigation\(href\)\}/);
  assert.match(shell, /reportMobileRouteCommit\(pathname\)/);
  assert.match(shell, /addEventListener\("popstate", cancelMobileRouteNavigation\)/);
  assert.match(metric, /"MOBILE_ROUTE_COMMIT"/);
  assert.match(metric, /isMobileRouteCommitTarget\(record\.route\)/);
});
