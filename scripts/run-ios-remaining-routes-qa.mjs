import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { installNutritionV1ApiFixtures } from "./run-nutrition-v1-qa.mjs";

// The 21 patterns missing retained direct observations at 5de7e4a. Redirects
// count as transitions, not as additional independently designed screens.
export const remainingRoutePatterns = [
  "/profile", "/settings/coaching-profile", "/settings/connections", "/settings/connections/chatgpt",
  "/settings/ai-imports", "/settings/ai-imports/chatgpt-setup",
  "/my-workout", "/my-workout/day/[dayId]", "/my-workout/day/[dayId]/add-exercise", "/my-workout/exercises/[exerciseId]", "/my-workout/muscle-load",
  "/calories/custom-food-meal", "/calories/weekly-overview", "/my-meal-plan/food-preferences",
  "/admin", "/admin/users", "/admin/api-status", "/admin/food-catalog",
  "/auth/consent-completion", "/auth/oauth-complete", "/reset-password"
];
const iosUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const absentId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const date = "2026-12-01";
const fixture = JSON.parse(await readFile(new URL("../lib/fixtures/train-mock-contract.json", import.meta.url), "utf8"));
const editorPath = `/my-workout/plans/${fixture.planIds.active}/edit`;
const dayPath = `/my-workout/day/${fixture.activeDayId}`;
const exercisePath = `/my-workout/exercises/${fixture.activeFirstExerciseId}`;
const fileName = (route, width, scale) => route.slice(1).replace(/[^a-z0-9]+/gi, "-").replace(/-$/, "") + `-${width}-${scale}`;

async function installReadFixtures(page, state) {
  await page.route(url => url.hostname.endsWith(".supabase.co") && ["user_fitness_constraints", "user_nutrition_preference_profiles", "user_ai_permission_settings", "user_workout_plan_exercises", "user_workout_plan_days", "user_workout_plans"].includes(url.pathname.split("/").at(-1)), async route => {
    assert.equal(route.request().method(), "GET", "private fixture must not be mutated");
    const url = new URL(route.request().url()), table = url.pathname.split("/").at(-1);
    let body = [], status = 200;
    if (table === "user_nutrition_preference_profiles" && state.foodError || table === "user_ai_permission_settings" && state.permissionError || table === "user_workout_plan_exercises" && state.exerciseError) {
      status = 503; body = { message: "QA read unavailable", code: "QA_READ_UNAVAILABLE" };
    } else if (table === "user_workout_plan_exercises" && url.searchParams.get("id") === `eq.${fixture.activeFirstExerciseId}`) {
      body = [{ id: fixture.activeFirstExerciseId, plan_day_id: fixture.activeDayId, workout_id: null, source_workout_id: null, exercise_name: fixture.activeFirstExerciseName, category: "strength", target_muscle: "Legs", equipment: "Barbell", sets: 4, reps: "6-8", rest_seconds: 120, instructions: "QA planned exercise instructions", exercise_url: null, video_url: null, custom_video_url: null, sort_order: 1, notes: "QA plan note", archived_at: null }];
    } else if (table === "user_workout_plan_days" && url.searchParams.get("id") === `eq.${fixture.activeDayId}`) {
      body = [{ id: fixture.activeDayId, plan_id: fixture.planIds.active, day_name: fixture.activeDayName, archived_at: null }];
    } else if (table === "user_workout_plans" && url.searchParams.get("id") === `eq.${fixture.planIds.active}`) {
      body = [{ id: fixture.planIds.active, user_id: fixture.userId, name: "Strength Foundation", archived_at: null }];
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route(url => ["/api/mcp/connections", "/api/mcp/activity", "/api/admin/api-status", "/api/admin/users"].includes(url.pathname), async route => {
    assert.equal(route.request().method(), "GET", "read-only route audit must not change connections or admin records");
    const pathname = new URL(route.request().url()).pathname;
    const failed = pathname === "/api/mcp/connections" && state.connectionError;
    const body = failed ? { error: "QA connection unavailable" } : pathname === "/api/mcp/connections" ? { connections: [] } : pathname === "/api/mcp/activity" ? { activities: [] } : pathname === "/api/admin/api-status" ? { providers: [{ provider: "QA configured provider", configured: true }, { provider: "QA unavailable provider", configured: false }] } : { users: [] };
    await route.fulfill({ status: failed ? 503 : 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  // No real account, consent, billing, role, catalog or nutrition mutation is
  // part of this suite. Mock-auth itself is not a real signed-in Supabase session.
  await page.route(url => url.pathname === "/api/user/consents" || url.pathname.startsWith("/api/billing/stripe/") || url.pathname.startsWith("/auth/v1/user"), async route => {
    if (route.request().method() === "GET") return route.fallback();
    state.blockedWrites++;
    await route.abort();
  });
}

export async function runRemainingIosRoutesQa({ browser, createContext, baseUrl, evidenceDir, headSha }) {
  await mkdir(evidenceDir, { recursive: true });
  const observations = [];
  const origin = new URL(baseUrl).origin;
  for (const width of [320, 390]) {
    const context = await createContext(browser, { width, height: width === 320 ? 720 : 844 }, { userAgent: iosUA, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await installNutritionV1ApiFixtures(context, { name: "ios-remaining-routes", language: "en", route: "/calories/food-hub" });
    const page = await context.newPage();
    const state = { foodError: false, permissionError: false, exerciseError: false, connectionError: false, blockedWrites: 0 };
    await installReadFixtures(page, state);
    let errors = [];
    page.on("pageerror", error => errors.push(error.name));
    const open = async (route, finalPath = route.split("?")[0]) => {
      const response = await page.goto(baseUrl + route, { waitUntil: "domcontentloaded", timeout: 30000 });
      assert.equal(response?.status(), 200);
      await page.waitForURL(url => url.origin === origin && url.pathname === finalPath, { timeout: 15000 });
      await page.waitForFunction(() => document.documentElement.dataset.plaivraPresentation === "ios");
    };
    const main = () => page.locator("#main-content");
    const heading = async text => { await page.getByRole("heading", { name: text, exact: true }).first().waitFor(); };
    const ready = async selector => { await page.locator(selector).first().waitFor(); };
    const test = async (pattern, run) => {
      errors = [];
      const item = { requestedRoute: pattern, viewport: [width, width === 320 ? 720 : 844], head: headSha, fixture: "mock-auth-read-only", captures: [], passed: false };
      try {
        await run();
        item.finalPath = new URL(page.url()).pathname;
        for (const scale of [100, 200]) {
          await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
          await page.evaluate(async () => { await document.fonts.ready; for (let i=0;i<3;i++) await new Promise(resolve => requestAnimationFrame(resolve)); window.scrollTo(0,0); });
          const metrics = await page.evaluate(() => ({ rootSize: parseFloat(getComputedStyle(document.documentElement).fontSize), viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, heading: document.querySelector("main h1")?.textContent?.trim() ?? null, route: location.pathname, query: location.search, mainCount: document.querySelectorAll("main").length }));
          const name = fileName(pattern, width, scale);
          await page.screenshot({ path: path.join(evidenceDir, name + ".png") });
          item.captures.push({ scale, screenshot: name + ".png", ...metrics });
          assert.ok(Math.abs(metrics.rootSize - scale * .16) < .5, "root text scale applied");
          assert.ok(metrics.scrollWidth <= metrics.viewport + 1, "horizontal overflow: " + JSON.stringify(metrics));
          assert.ok(metrics.mainCount === 1, "single main landmark");
          if (pattern === "/calories/weekly-overview") {
            const links = await page.locator("[data-ios-diary-destinations] a").evaluateAll(nodes => nodes.map(link => {
              const box = link.getBoundingClientRect(), parent = link.parentElement.getBoundingClientRect();
              const style = getComputedStyle(link), icon = link.querySelector("svg").getBoundingClientRect();
              const ctx = document.createElement("canvas").getContext("2d");
              ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
              const available = parent.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - icon.width - parseFloat(style.columnGap);
              const brokenWords = [];
              const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                for (const word of node.textContent.matchAll(/\S+/gu)) {
                  const range = document.createRange(); range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
                  const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top)));
                  if (lines.size > 1 && (ctx.measureText(word[0]).width <= available + 1 || box.width < parent.width - 1)) brokenWords.push(word[0]);
                }
              }
              return { href: link.getAttribute("href"), height: box.height, brokenWords, fits: box.left >= parent.left - 1 && box.right <= parent.right + 1 && link.scrollWidth <= link.clientWidth + 1 };
            }));
            item.captures.at(-1).diaryDestinations = links;
            assert.deepEqual(links.map(link => link.href), ["/my-meal-plan", "/calories/food-hub", "/my-recipes"]);
            assert.ok(links.every(link => link.height >= 44 && link.fits && !link.brokenWords.length), "Diary destination text and targets must fit: " + JSON.stringify(links));
          }
          if (["/my-workout/day/[dayId]", "/my-workout/day/[dayId]/add-exercise"].includes(pattern)) {
            const footer = main().locator("[data-train-editor] [data-train-sticky-footer]");
            const position = await footer.evaluate(node => getComputedStyle(node).position);
            if (scale === 200) {
              assert.equal(position, "static", "large-text editor save footer must not cover the form");
              const save = footer.getByRole("button", { name: "Save changes", exact: true });
              await save.scrollIntoViewIfNeeded();
              const visible = await save.evaluate(node => {
                const box = node.getBoundingClientRect(), nav = document.querySelector("[data-ios-mobile-nav]")?.getBoundingClientRect();
                return box.top >= 0 && box.bottom <= (nav?.top ?? innerHeight) + 1 && box.left >= 0 && box.right <= innerWidth + 1;
              });
              assert.ok(visible, "in-flow save must remain reachable above the tab bar");
              await page.evaluate(() => window.scrollTo(0, 0));
            }
            item.captures.at(-1).editorFooterPosition = position;
          }
        }
        assert.equal(errors.length, 0, "uncaught page errors: " + errors.join(","));
        assert.equal(state.blockedWrites, 0, "audit must not attempt account mutations");
        item.passed = true;
      } catch (error) {
        item.error = String(error.message).slice(0, 1000);
        item.finalPath = new URL(page.url()).pathname;
        await page.screenshot({ path: path.join(evidenceDir, fileName(pattern, width, "failure") + ".png"), timeout: 5000 }).catch(() => undefined);
      } finally {
        item.pageErrors = [...errors];
        await page.evaluate(() => document.documentElement.style.removeProperty("font-size")).catch(() => undefined);
        Object.assign(state, { foodError: false, permissionError: false, exerciseError: false, connectionError: false, blockedWrites: 0 });
        observations.push(item);
      }
    };
    await test("/profile", async () => {
      await open("/profile"); await ready("[data-ios-profile-editor]");
      assert.equal(await main().getByLabel("Email", { exact: true }).isDisabled(), true);
      assert.equal(await main().getByRole("button", { name: "Save profile", exact: true }).isDisabled(), true);
    });
    await test("/settings/coaching-profile", async () => {
      await open("/settings/coaching-profile"); await ready("[data-ios-context-fields]"); await ready("[data-ios-food-preferences-form] #weekly-budget");
      assert.equal(await main().getByLabel("Movements or activities to avoid", { exact: true }).count(), 1);
      assert.equal(await main().getByLabel("Allergies", { exact: true }).count(), 1);
      assert.equal(await main().getByRole("button", { name: "Save fitness constraints", exact: true }).isDisabled(), true);
      assert.equal(await main().getByRole("button", { name: "Save changes", exact: true }).isDisabled(), true);
    });
    await test("/settings/connections", async () => {
      state.connectionError = true; state.permissionError = true;
      await open("/settings/connections"); await main().getByText("QA connection unavailable", { exact: true }).first().waitFor();
      await main().getByText("Permission state could not be confirmed", { exact: true }).waitFor();
      assert.equal(await main().getByRole("button", { name: "Revoke connection", exact: true }).isDisabled(), true);
      assert.equal(await main().getByRole("button", { name: "Retry before saving", exact: true }).isDisabled(), true);
      state.connectionError = false; state.permissionError = false;
      await page.reload({ waitUntil: "domcontentloaded" }); await main().getByText("No saved permission choices yet", { exact: true }).waitFor();
      await main().getByText("Not connected", { exact: true }).first().waitFor();
    });
    await test("/settings/connections/chatgpt", async () => {
      await open("/settings/connections/chatgpt"); await heading("Connect Plaivra to ChatGPT");
      await heading("Connect from ChatGPT");
      const unavailable = main().getByText("The public Plaivra connection endpoint is not configured for this deployment.", { exact: true });
      if (await unavailable.count()) assert.equal(await main().getByRole("button", { name: "Open ChatGPT" }).isDisabled(), true);
      else assert.equal(await main().getByRole("link", { name: "Open ChatGPT" }).getAttribute("href"), "https://chatgpt.com/");
    });
    await test("/settings/ai-imports", async () => { await open("/settings/ai-imports", "/settings/connections"); await heading("ChatGPT Connection"); });
    await test("/settings/ai-imports/chatgpt-setup", async () => { await open("/settings/ai-imports/chatgpt-setup", "/settings/connections/chatgpt"); await heading("Connect Plaivra to ChatGPT"); });
    await test("/my-workout", async () => { await open("/my-workout", "/my-workout/plans"); await ready("[data-train-today-card]"); });
    await test("/my-workout/day/[dayId]", async () => {
      await open(dayPath, editorPath); assert.equal(new URL(page.url()).searchParams.get("day"), fixture.activeDayId);
      await ready("[data-phase4b-plan-muscle-load]"); assert.equal(await page.getByRole("button", { name: "Current day", exact: true }).first().getAttribute("aria-pressed"), "true");
    });
    await test("/my-workout/day/[dayId]/add-exercise", async () => {
      await open(dayPath + "/add-exercise", editorPath); assert.equal(new URL(page.url()).searchParams.get("day"), fixture.activeDayId); assert.equal(new URL(page.url()).searchParams.get("picker"), "exercise");
      const picker = page.getByRole("dialog", { name: "Add exercises to " + fixture.activeDayName }); await picker.waitFor();
      await page.screenshot({ path: path.join(evidenceDir, `exercise-picker-${width}.png`) });
      await page.keyboard.press("Escape"); await picker.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("button", { name: "Current day", exact: true }).first().getAttribute("aria-pressed"), "true");
    });
    await test("/my-workout/exercises/[exerciseId]", async () => {
      state.exerciseError = true; await open(exercisePath); await ready('[data-ios-plan-exercise-state="failed"]');
      state.exerciseError = false; await main().getByRole("button", { name: "Try again", exact: true }).click(); await ready('[data-ios-plan-exercise-state="ready"]');
      assert.match(await main().locator("[data-ios-plan-exercise-context]").innerText(), /Strength Foundation/);
      assert.equal(await main().getByRole("link", { name: "Back to plan", exact: true }).getAttribute("href"), `/my-workout/plans/${fixture.planIds.active}?day=${fixture.activeDayId}`);
      await open(`/my-workout/exercises/${absentId}`); await ready('[data-ios-plan-exercise-state="not_found"]'); assert.equal(await main().locator("[data-ios-plan-exercise-context]").count(), 0);
      await open(exercisePath); await ready('[data-ios-plan-exercise-state="ready"]');
    });
    await test("/my-workout/muscle-load", async () => { await open("/my-workout/muscle-load"); await ready("[data-muscle-load-overview] [data-phase4b-plan-muscle-load]"); assert.equal(await main().locator('a[href="/my-workout/plans"]').count() >= 1, true); });
    await test("/calories/custom-food-meal", async () => { await open("/calories/custom-food-meal", "/calories/food-hub"); assert.equal(new URL(page.url()).searchParams.get("builder"), "1"); await ready("[data-ios-library-actions]"); });
    await test("/calories/weekly-overview", async () => { await open("/calories/weekly-overview", "/calories"); await ready("#actual-heading"); });
    await test("/my-meal-plan/food-preferences", async () => {
      const requested = `/my-meal-plan/food-preferences?tab=week&date=${date}`;
      state.foodError = true; await open(requested); await main().getByText("Food preferences could not be loaded.", { exact: true }).waitFor(); assert.equal(await main().locator("#weekly-budget").count(), 0);
      state.foodError = false; await main().getByRole("button", { name: "Retry", exact: true }).click(); await ready("[data-ios-food-preferences-form] #weekly-budget");
      await main().getByLabel("Weekly budget", { exact: true }).fill("-1"); await main().getByText("Enter a non-negative number or leave the field empty.", { exact: true }).waitFor(); assert.equal(await main().getByRole("button", { name: "Save changes", exact: true }).isDisabled(), true);
      await main().getByLabel("Weekly budget", { exact: true }).fill("");
      await main().getByRole("button", { name: "Back", exact: true }).click(); await page.waitForURL(url => url.pathname === "/my-meal-plan" && url.searchParams.get("tab") === "week" && url.searchParams.get("date") === date);
      await open(requested); await ready("[data-ios-food-preferences-form] #weekly-budget");
    });
    await test("/admin", async () => { await open("/admin"); await ready("[data-ios-admin-destinations]"); assert.deepEqual(await main().locator("[data-ios-admin-destinations] > a").evaluateAll(nodes => nodes.map(n => n.getAttribute("href"))), ["/admin/users", "/admin/api-status"]); });
    await test("/admin/users", async () => { await open("/admin/users"); await ready("[data-ios-admin-users-unavailable]"); assert.equal(await main().locator("form").count(), 0, "no default settings mutation when admin data is unverified"); });
    await test("/admin/api-status", async () => { await open("/admin/api-status"); await main().getByText("QA configured provider", { exact: true }).waitFor(); const rows = main().locator("[data-ios-admin-provider]"); assert.equal(await rows.count(), 2); assert.match(await rows.nth(1).innerText(), /Not configured/); });
    await test("/admin/food-catalog", async () => { await open("/admin/food-catalog"); await ready("[data-ios-catalog-review] [role=alert]"); assert.equal(await main().locator("[data-ios-catalog-candidate]").count(), 0); assert.equal(await main().getByRole("button", { name: "Publish", exact: true }).count(), 0); });
    await test("/auth/consent-completion", async () => { await open("/auth/consent-completion?next=https%3A%2F%2Fexample.invalid", "/dashboard"); await ready('[data-ios-today-layout="ios"]'); await open("/auth/consent-completion?next=%2Fabout", "/about"); await heading("The Paradigm Shift in Fitness"); });
    await test("/auth/oauth-complete", async () => { const response = await page.goto(baseUrl + "/auth/oauth-complete?next=https%3A%2F%2Fexample.invalid", { waitUntil: "domcontentloaded" }); assert.equal(response?.status(), 200); await page.waitForURL(url => url.origin === origin && ["/login", "/dashboard"].includes(url.pathname)); await page.locator("main").first().waitFor(); });
    await test("/reset-password", async () => {
      await open("/reset-password"); await heading("Choose a new password"); const first = main().getByLabel("New password", { exact: true }), confirm = main().getByLabel("Confirm password", { exact: true }), save = main().getByRole("button", { name: "Update password", exact: true });
      assert.equal(await first.getAttribute("autocomplete"), "new-password"); await first.fill("QA-Test-Only!"); await confirm.fill("different"); assert.equal(await save.isDisabled(), true); await main().getByRole("button", { name: "Show password", exact: true }).click(); assert.equal(await first.getAttribute("type"), "text"); await main().getByRole("button", { name: "Hide password", exact: true }).click(); assert.equal(await first.getAttribute("type"), "password"); await first.fill(""); await confirm.fill("");
    });
    await context.close();
  }
  assert.deepEqual([...new Set(observations.map(item => item.requestedRoute))].sort(), [...remainingRoutePatterns].sort(), "route inventory must not shrink");
  const failures = observations.filter(item => !item.passed);
  const report = { headSha, patterns: remainingRoutePatterns, observations, failures: failures.length, passed: failures.length === 0, passingPatterns: remainingRoutePatterns.filter(pattern => observations.filter(item => item.requestedRoute === pattern && item.passed).length === 2) };
  await writeFile(path.join(evidenceDir, "remaining-routes-results.json"), JSON.stringify(report, null, 2));
  return report;
}
