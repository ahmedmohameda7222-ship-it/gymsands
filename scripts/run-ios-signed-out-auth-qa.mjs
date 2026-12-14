import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { devices, webkit } from "@playwright/test";

// This suite must run against the existing non-mock-auth production build on
// loopback. Browser auth transport is synthetic and cannot leave the fixture.
const base = new URL(process.env.QA_BASE_URL || "http://127.0.0.1:3000");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname) && base.protocol === "http:", "signed-out QA requires a loopback application");
assert.equal(process.env.NEXT_PUBLIC_USE_MOCK_AUTH, "false", "signed-out QA requires mock auth disabled");
const fixtureOrigin = "https://example.supabase.co";
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, fixtureOrigin, "signed-out QA requires the CI placeholder auth origin");
const evidence = path.resolve(process.env.QA_AUTH_EVIDENCE_DIR || "ci-reports/signed-out-auth-evidence");
const headSha = process.env.QA_HEAD_SHA || null;
const workflowRunId = process.env.QA_WORKFLOW_RUN_ID || null;
const email = "qa-form@example.invalid";
const password = "FixtureOnly!42";
const rejectMessage = "QA fixture: request rejected";
const results = [];
const diagnostics = [];
await mkdir(evidence, { recursive: true });

const profiles = [
  { id: "iphone-320-en", width: 320, height: 720, language: "en", scale: 200, theme: "light" },
  { id: "iphone-390-ar", width: 390, height: 844, language: "ar", scale: 200, theme: "dark" },
  { id: "iphone-430-en", width: 430, height: 932, language: "en", scale: 100, theme: "light" },
];
const browser = await webkit.launch();
try {
  for (const profile of profiles) {
    const context = await browser.newContext({
      userAgent: devices["iPhone 13"].userAgent,
      viewport: { width: profile.width, height: profile.height },
      deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      locale: profile.language, colorScheme: profile.theme,
      reducedMotion: "reduce", serviceWorkers: "block",
    });
    const requests = [];
    const unexpected = [];
    const pageErrors = [];
    const rscFailures = [];
    let recoverAttempts = 0;
    await context.addCookies([{ name: "plaivra.language.v1", value: profile.language, url: base.origin }]);
    await context.addInitScript(language => {
      try { localStorage.setItem("plaivra.language.v1", language); } catch { /* opaque initial origin */ }
    }, profile.language);
    // Deny external traffic other than the intercepted placeholder auth API.
    // Never log a request body, token, or credentials in the evidence.
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      if (url.origin === base.origin) {
        if (["GET", "HEAD", "OPTIONS"].includes(method)) return route.continue();
        // Client metrics are not part of this signed-out form test. No
        // same-origin mutation is allowed to reach an application handler.
        return route.abort();
      }
      if (url.origin !== fixtureOrigin || !url.pathname.startsWith("/auth/v1/")) return route.abort();
      const headers = {
        "access-control-allow-origin": base.origin,
        "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
        "access-control-allow-headers": request.headers()["access-control-request-headers"] || "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      const endpoint = url.pathname;
      const expected = method === "POST" && ["/auth/v1/token", "/auth/v1/signup", "/auth/v1/recover"].includes(endpoint);
      if (!expected) {
        unexpected.push({ method, endpoint });
        return route.fulfill({ status: 400, headers, json: { code: "fixture_unexpected", msg: rejectMessage, message: rejectMessage } });
      }
      let body;
      try { body = request.postDataJSON(); } catch {
        unexpected.push({ method, endpoint, invalidBody: true });
        return route.fulfill({ status: 400, headers, json: { code: "fixture_invalid_body", msg: rejectMessage } });
      }
      requests.push({ method, endpoint, fixtureEmail: body?.email === email, fixturePassword: endpoint === "/auth/v1/recover" || body?.password === password });
      const retrySucceeded = endpoint === "/auth/v1/recover" && ++recoverAttempts === 2;
      return route.fulfill({
        status: retrySucceeded ? 200 : 400,
        headers,
        json: retrySucceeded ? {} : { code: "fixture_rejected", msg: rejectMessage, message: rejectMessage, error_description: rejectMessage },
      });
    });
    let page;
    // Each direct form scenario owns a document. Keep previous pages alive
    // until the fixture boundary is checked, rather than abruptly navigating
    // a document that may still be issuing Next.js speculative RSC requests.
    // The recovery-to-login transition remains a real same-page interaction.
    async function newScenarioPage() {
      const scenarioPage = await context.newPage();
      scenarioPage.setDefaultTimeout(15000);
      scenarioPage.on("pageerror", error => pageErrors.push({
        path: new URL(scenarioPage.url()).pathname,
        message: error.message.slice(0, 250),
      }));
      scenarioPage.on("requestfailed", request => {
        const url = new URL(request.url());
        if (url.origin === base.origin && url.searchParams.has("_rsc")) {
          rscFailures.push({ path: url.pathname, error: request.failure()?.errorText || "unknown" });
        }
      });
      return scenarioPage;
    }
    async function check(name, run) {
      try { await run(); results.push({ profile: profile.id, name, passed: true }); }
      catch (error) { results.push({ profile: profile.id, name, passed: false, error: String(error.message).slice(0, 1000) }); }
    }
    async function open(route) {
      page = await newScenarioPage();
      const response = await page.goto(new URL(route, base).href, { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200);
      await page.waitForFunction(direction => document.documentElement.dataset.plaivraPresentation === "ios" && document.documentElement.dir === direction, profile.language === "ar" ? "rtl" : "ltr");
      await page.locator("main form").waitFor();
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", `${scale}%`, "important"), profile.scale);
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
    }
    async function geometry(name) {
      await page.screenshot({ path: path.join(evidence, `${profile.id}-${name}.png`) });
      const metrics = await page.locator("main").evaluate(main => {
        const visible = element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
        const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const fields = [...main.querySelectorAll("form input:not([type=checkbox])")].filter(visible).map(input => ({
          id: input.id, font: parseFloat(getComputedStyle(input).fontSize), labelled: Boolean(input.labels?.length),
        }));
        const passwordFields = [...main.querySelectorAll("input[type=password]")].map(input => {
          const toggle = input.parentElement.querySelector("button");
          const ir = input.getBoundingClientRect();
          const tr = toggle?.getBoundingClientRect();
          const style = getComputedStyle(input);
          return { id: input.id, logicalEnd: Boolean(tr && (style.direction === "rtl" ? Math.abs(tr.left - ir.left) <= 1 : Math.abs(tr.right - ir.right) <= 1)), protectedInset: Boolean(tr && parseFloat(style.paddingInlineEnd) >= tr.width - 1), target: Boolean(tr && tr.width >= 44 && tr.height >= 44), named: Boolean(toggle?.getAttribute("aria-label")) };
        });
        const languageSwitchers = [...main.querySelectorAll("[data-ios-language-switcher]")].filter(visible).map(group => {
          const box = group.getBoundingClientRect();
          const buttons = [...group.querySelectorAll("button")].map(button => {
            const bounds = button.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(button);
            const lines = [...range.getClientRects()].filter(rect => rect.width > 1);
            return {
              font: parseFloat(getComputedStyle(button).fontSize),
              target: bounds.width >= 44 && bounds.height >= 44,
              singleLine: lines.length > 0 && lines.every(rect => Math.abs(rect.top - lines[0].top) < 1),
              inBounds: lines.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1),
            };
          });
          return { inViewport: box.left >= -1 && box.right <= innerWidth + 1, buttons };
        });
        const headingGeometry = [...main.querySelectorAll("h1")].filter(visible).map(heading => {
          const bounds = heading.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(heading);
          const lines = [...range.getClientRects()].filter(rect => rect.width > 1);
          return {
            text: heading.textContent?.trim(),
            width: bounds.width,
            font: parseFloat(getComputedStyle(heading).fontSize),
            lineWidths: lines.map(rect => rect.width),
            textFits: lines.length > 0 && lines.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1),
          };
        });
        return { headings: headingGeometry.length, headingGeometry, root, fields, passwordFields, languageSwitchers, viewport: innerWidth, scroll: document.documentElement.scrollWidth };
      });
      await writeFile(path.join(evidence, `${profile.id}-${name}-geometry.json`), JSON.stringify(metrics, null, 2));
      assert.equal(metrics.headings, 1, "one visible page heading is required");
      assert.ok(metrics.headingGeometry.every(heading => heading.textFits && heading.font >= metrics.root * 1.5 - .5), `heading must retain text scale and fit its reading measure: ${JSON.stringify(metrics.headingGeometry)}`);
      assert.ok(Math.abs(metrics.root - profile.scale * .16) < .5, "synthetic root scale applied");
      assert.ok(metrics.scroll <= metrics.viewport + 1, "document overflow");
      assert.ok(metrics.fields.length && metrics.fields.every(field => field.labelled && field.font >= metrics.root - .5), "form fields must have labels and follow text scale");
      assert.ok(metrics.passwordFields.every(field => field.logicalEnd && field.protectedInset && field.target && field.named), "password reveal control must be named, tappable, and at the logical end");
      if (name !== "reset") {
        assert.equal(metrics.languageSwitchers.length, 1, "one visible public language switcher");
        const switcher = metrics.languageSwitchers[0];
        assert.ok(switcher.inViewport && switcher.buttons.length === 2 && switcher.buttons.every(button => button.target && button.singleLine && button.inBounds && button.font >= metrics.root * .75 - .5), "language labels must scale and stay on one line within tappable controls");
      }
    }
    async function visibleError() {
      await page.locator('main [role="status"]').filter({ hasText: rejectMessage }).waitFor();
      assert.equal(await page.locator('main form button[type="submit"]').isEnabled(), true, "submit is available after a rejected request");
    }
    async function togglePassword(id) {
      const input = page.locator(`#${id}`);
      const toggle = input.locator("..").locator("button");
      await toggle.click();
      assert.equal(await input.getAttribute("type"), "text");
      await toggle.click();
      assert.equal(await input.getAttribute("type"), "password");
    }
    await check("login", async () => {
      await open("/login?next=%2Fprogress");
      await geometry("login");
      assert.equal(await page.locator("#email").getAttribute("autocomplete"), "email");
      assert.equal(await page.locator("#password").getAttribute("autocomplete"), "current-password");
      await togglePassword("password");
      // A real keyboard transition reaches the next input, not a hidden field.
      await page.locator("#email").focus();
      await page.keyboard.press("Tab");
      assert.ok(await page.locator("#password").evaluate(input => document.activeElement === input), "keyboard focus must progress from email to password");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator("#password").press("Enter");
      await visibleError();
      assert.equal(new URL(page.url()).pathname, "/login", "rejected login must not redirect");
      assert.equal(requests.filter(r => r.endpoint === "/auth/v1/token").length, 1);
    });
    await check("register", async () => {
      await open("/register");
      await geometry("register");
      const submit = page.locator('main form button[type="submit"]');
      assert.equal(await page.locator("#registration-age").getAttribute("autocomplete"), "off", "age is not a birth year");
      assert.equal(await page.locator("#password").getAttribute("autocomplete"), "new-password");
      assert.equal(await page.locator("#confirm-password").getAttribute("autocomplete"), "new-password");
      await togglePassword("confirm-password");
      await page.locator("#full-name").fill("Synthetic QA");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator("#confirm-password").fill(password);
      await page.locator("#registration-age").fill("15");
      const consents = page.locator('main fieldset input[type="checkbox"]');
      assert.equal(await consents.count(), 5);
      for (const checkbox of await consents.all()) await checkbox.check();
      assert.equal(await submit.isEnabled(), false, "underage form must not submit");
      await page.locator("#registration-age").fill("25");
      await consents.last().uncheck();
      assert.equal(await submit.isEnabled(), false, "missing required consent must block submission");
      await consents.last().check();
      await page.locator("#confirm-password").fill("Different!42");
      assert.equal(await submit.isEnabled(), false, "password mismatch must block submission");
      assert.equal(requests.filter(r => r.endpoint === "/auth/v1/signup").length, 0);
      await page.locator("#confirm-password").fill(password);
      await submit.click();
      await visibleError();
      assert.equal(new URL(page.url()).pathname, "/register");
      assert.equal(requests.filter(r => r.endpoint === "/auth/v1/signup").length, 1);
    });
    await check("recovery", async () => {
      await open("/forgot-password");
      await geometry("recovery");
      const submit = page.locator('main form button[type="submit"]');
      assert.equal(await page.locator("#forgot-email").getAttribute("autocomplete"), "email");
      assert.equal(await submit.isEnabled(), false, "empty recovery form is disabled");
      await page.locator("#forgot-email").fill(email);
      await submit.click();
      await visibleError();
      await submit.click();
      await page.locator('main [role="status"]').filter({ hasText: profile.language === "ar" ? "تم إرسال رابط الاستعادة" : "Reset link sent" }).waitFor();
      assert.equal(requests.filter(r => r.endpoint === "/auth/v1/recover").length, 2);
      await page.locator('main a[href="/login"]').click();
      await page.waitForURL(url => url.pathname === "/login");
      await page.locator("main form #email").waitFor({ state: "visible" });
      await page.locator("main form #password").waitFor({ state: "visible" });
      assert.equal(await page.locator("#password").getAttribute("autocomplete"), "current-password", "recovery link must reach the actual login form");
    });
    await check("reset-validation", async () => {
      await open("/reset-password");
      await geometry("reset");
      const arabic = profile.language === "ar";
      await page.getByRole("heading", { level: 1, name: arabic ? "اختر كلمة مرور جديدة" : "Choose a new password" }).waitFor();
      await page.getByLabel(arabic ? "كلمة المرور الجديدة" : "New password", { exact: true }).waitFor();
      await page.getByLabel(arabic ? "تأكيد كلمة المرور" : "Confirm password", { exact: true }).waitFor();
      await page.getByRole("button", { name: arabic ? "إظهار كلمة المرور" : "Show password", exact: true }).waitFor();
      await page.getByRole("button", { name: arabic ? "إظهار تأكيد كلمة المرور" : "Show confirm password", exact: true }).waitFor();
      const submit = page.getByRole("button", { name: arabic ? "تحديث كلمة المرور" : "Update password", exact: true });
      await togglePassword("new-password");
      await page.locator("#new-password").fill(password);
      await page.locator("#confirm-new-password").fill("Different!42");
      assert.equal(await submit.isEnabled(), false, "mismatch must not update password");
      await page.locator("#confirm-new-password").fill(password);
      assert.equal(await submit.isEnabled(), true);
      // Never create a recovery session or submit a password mutation.
    });
    await check("fixture-boundary", async () => {
      assert.deepEqual(unexpected, [], "no unapproved auth endpoint was contacted");
      assert.ok(requests.every(r => r.fixtureEmail && r.fixturePassword), "only synthetic form values may leave browser handlers");
      assert.equal(requests.length, 4, "each expected auth action occurred exactly once (recovery twice)");
      assert.deepEqual(pageErrors, [], "no uncaught page errors");
    });
    diagnostics.push({ profile: profile.id, pageErrors, rscFailures });
    await context.close();
  }
} finally { await browser.close(); }
const failures = results.filter(result => !result.passed);
await writeFile(path.join(evidence, "signed-out-auth-report.json"), JSON.stringify({ headSha, workflowRunId, browser: "webkit", mode: "non-mock-auth-production-build", transport: "synthetic-intercepted", scaleKind: "synthetic-root-font", profiles, results, failures, diagnostics, passed: failures.length === 0 }, null, 2));
console.log(`Signed-out auth WebKit QA: ${results.length - failures.length}/${results.length} passed`);
for (const failure of failures) console.error(`${failure.profile}/${failure.name}: ${failure.error}`);
assert.equal(failures.length, 0);
