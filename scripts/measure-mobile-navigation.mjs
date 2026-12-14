import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const routes = ["/dashboard", "/my-workout/plans", "/calories", "/progress"];
const headings = {
  "/dashboard": "[data-ios-today-title] h1",
  "/my-workout/plans": "[data-ios-train-overview] h1",
  "/calories": "[data-ios-diary-header] h1",
  "/progress": "h1",
};
const nav = "[data-ios-mobile-nav]";
const linkSelector = (target) => `${nav} a[href="${target}"]`;

export function assertLocalBenchmarkUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Navigation benchmark requires a disposable local HTTP QA origin.");
  }
  return url.origin;
}

export function summarizeNavigationSamples(samples) {
  const groups = new Map();
  for (const sample of samples) {
    const { engine, mode, from, to } = sample;
    const key = JSON.stringify([engine, mode, from, to]);
    if (!groups.has(key)) groups.set(key, { engine, mode, from, to, samples: [] });
    groups.get(key).samples.push(sample);
  }
  return Array.from(groups.values(), ({ samples: group, ...identity }) => {
    const successful = group.filter((sample) => sample.outcome === "ok");
    const result = { ...identity, attempted: group.length, failed: group.length - successful.length };
    const summarize = (key, source) => {
      const values = source.map((sample) => sample[key]).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
      const percentile = (q) => values.length ? values[Math.ceil(values.length * q) - 1] : null;
      return { count: values.length, missing: source.length - values.length, p50: percentile(.5), p75: percentile(.75), p95: percentile(.95) };
    };
    for (const key of ["feedbackMs", "commitMs", "headingMs"]) result[key] = summarize(key, successful);
    // Initial document observations remain valid if the subsequent tap fails.
    if (identity.mode === "first-visit") {
      for (const key of ["initialHeadingObservedMs", "initialNextJsRequests", "initialNextJsEncodedBytes"]) result[key] = summarize(key, group);
    }
    return result;
  });
}

async function waitForRoute(page, target) {
  await page.waitForFunction(({ target, selector, link }) => {
    const main = document.querySelector("#main-content");
    const heading = main?.querySelector(selector);
    const rect = heading?.getBoundingClientRect();
    return location.pathname === target && main?.getAttribute("data-ios-route") === target
      && document.querySelector(link)?.getAttribute("aria-current") === "page"
      && !main.querySelector("[data-private-route-loading]") && rect?.width > 0 && rect.height > 0
      && (target !== "/progress" || heading.textContent.trim() === "Progress Tracker");
  }, { target, selector: headings[target], link: linkSelector(target) }, { timeout: 15_000 });
}

async function captureInitialDocument(page) {
  return page.evaluate(() => {
    const initialHeadingObservedMs = performance.now();
    const scripts = performance.getEntriesByType("resource").filter((entry) => {
      const url = new URL(entry.name);
      return url.origin === location.origin && url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js");
    });
    const completeSizes = scripts.length > 0 && scripts.every((entry) => Number.isFinite(entry.encodedBodySize) && entry.encodedBodySize > 0);
    return {
      initialHeadingObservedMs,
      initialNextJsRequests: scripts.length,
      initialNextJsEncodedBytes: completeSizes ? scripts.reduce((sum, entry) => sum + entry.encodedBodySize, 0) : null,
    };
  });
}

async function measure(page, target) {
  const link = linkSelector(target);
  await page.locator(link).waitFor({ state: "visible", timeout: 15_000 });
  await page.evaluate(({ target, link, headingSelector }) => {
    const probe = { feedbackMs: null, commitMs: null, headingMs: null };
    let frame = 0;
    function start(event) {
      if (!event.target?.closest(link)) return;
      document.removeEventListener("pointerdown", start, true);
      const began = performance.now();
      function observe() {
        const elapsed = performance.now() - began;
        const anchor = document.querySelector(link);
        const main = document.querySelector("#main-content");
        const selected = anchor?.getAttribute("aria-current") === "page";
        if (probe.feedbackMs === null && (anchor?.matches(":active") || anchor?.querySelector("[data-navigation-pending]") || selected)) probe.feedbackMs = elapsed;
        if (location.pathname === target && main?.getAttribute("data-ios-route") === target && selected) {
          if (probe.commitMs === null) probe.commitMs = elapsed;
          const heading = main.querySelector(headingSelector);
          const rect = heading?.getBoundingClientRect();
          if (!main.querySelector("[data-private-route-loading]") && rect?.width > 0 && rect.height > 0
            && (target !== "/progress" || heading.textContent.trim() === "Progress Tracker")) probe.headingMs = elapsed;
        }
        if (probe.headingMs === null && elapsed < 15_000) frame = requestAnimationFrame(observe);
      }
      frame = requestAnimationFrame(observe);
    }
    document.addEventListener("pointerdown", start, true);
    window.__plaivraQaNavigationProbe = { probe, dispose() { document.removeEventListener("pointerdown", start, true); cancelAnimationFrame(frame); } };
  }, { target, link, headingSelector: headings[target] });
  try {
    await page.locator(link).tap({ timeout: 15_000 });
    await page.waitForFunction(() => window.__plaivraQaNavigationProbe?.probe.headingMs != null, null, { timeout: 15_000 });
    return await page.evaluate(() => window.__plaivraQaNavigationProbe.probe);
  } finally {
    await page.evaluate(() => { window.__plaivraQaNavigationProbe?.dispose(); delete window.__plaivraQaNavigationProbe; }).catch(() => undefined);
  }
}

export async function runMobileNavigationBenchmark({ engines, createContext, baseUrl, evidenceDir, headSha, firstVisitCount = 20, warmCount = 30 }) {
  baseUrl = assertLocalBenchmarkUrl(baseUrl);
  const samples = [];
  const contextOptions = { userAgent: IOS_UA, isMobile: true, hasTouch: true, deviceScaleFactor: 1, locale: "en-US" };
  const viewport = { width: 390, height: 844 };
  for (const [engine, browserType] of Object.entries(engines)) {
    const browser = await browserType.launch({ headless: true });
    try {
      for (let i = 0; i < routes.length; i++) {
        const from = routes[i], to = routes[(i + 1) % routes.length];
        for (const [mode, count] of [["first-visit", firstVisitCount], ["warm", warmCount]]) {
          let context, page;
          try {
            for (let iteration = 0; iteration < count; iteration++) {
              const identity = { engine, mode, from, to, iteration: iteration + 1 };
              let initial = {};
              let stage = "context";
              try {
                if (!context) {
                  context = await createContext(browser, viewport, contextOptions);
                  page = await context.newPage();
                  stage = "initial-route";
                  await page.goto(baseUrl + from, { waitUntil: "domcontentloaded", timeout: 30_000 });
                  await waitForRoute(page, from);
                  if (mode === "first-visit") {
                    stage = "startup-metrics";
                    initial = await captureInitialDocument(page);
                  } else {
                    stage = "warm-prime";
                    await measure(page, to);
                    await measure(page, from);
                  }
                } else {
                  stage = "return-to-source";
                  await measure(page, from);
                }
                stage = "target-navigation";
                samples.push({ ...identity, ...initial, outcome: "ok", ...await measure(page, to) });
              } catch {
                samples.push({ ...identity, ...initial, outcome: "failed", failureStage: stage });
                // Re-prime rather than count a fresh document as warm.
                await context?.close(); context = undefined; page = undefined;
              } finally {
                if (mode === "first-visit") { await context?.close(); context = undefined; page = undefined; }
              }
            }
          } finally { await context?.close(); }
        }
      }
    } finally { await browser.close(); }
  }
  const report = {
    headSha, fixture: "local-mock-auth-rendered-qa", viewport, samples, summary: summarizeNavigationSamples(samples),
    definitions: {
      feedbackMs: "pointerdown handler to first animation-frame observation of active, pending or selected tab state; not a pixel-paint measurement",
      commitMs: "pointerdown handler to matching pathname, app shell and selected tab observed in an animation frame",
      headingMs: "pointerdown handler to visible matching route heading without private route loading shell; not data-ready",
      initialHeadingObservedMs: "document time origin to the Playwright observation after matching initial route heading; includes observer scheduling, not isolated auth bootstrap",
      initialNextJsRequests: "completed same-origin Next static JS resource entries observed at initial heading; excludes requests still in flight",
      initialNextJsEncodedBytes: "sum of encoded body bytes of those entries, null if any size is unavailable or no script was observed; not total bundle size or transfer bytes",
      firstVisit: "fresh browser context; ordinary Next prefetch can occur before tap",
      warm: "revisited route in same document; fixture routing disables browser HTTP cache",
    },
    failed: samples.filter((sample) => sample.outcome === "failed").length,
  };
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(path.join(evidenceDir, "mobile-navigation-benchmark.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return report;
}
