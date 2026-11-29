import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

// Browser emulation on the actual Next.js target; not real-device Safari certification.
export async function runIosMobileShellQa({ browser, createContext, baseUrl, evidenceDir }) {
  const cases = [
    { id: "iphone-390", viewport: { width: 390, height: 844 }, userAgent: IOS_UA, mobile: true, ios: true, actions: true },
    { id: "iphone-320", viewport: { width: 320, height: 720 }, userAgent: IOS_UA, mobile: true, ios: true, actions: false },
    { id: "android-390", viewport: { width: 390, height: 844 }, userAgent: ANDROID_UA, mobile: true, ios: false, actions: false },
    { id: "desktop-1280", viewport: { width: 1280, height: 800 }, mobile: false, ios: false, actions: false }
  ];
  const observations = [];
  await mkdir(evidenceDir, { recursive: true });
  for (const scene of cases) {
    const context = await createContext(browser, scene.viewport, {
      ...(scene.userAgent ? { userAgent: scene.userAgent } : {}),
      isMobile: scene.mobile,
      hasTouch: scene.mobile,
      deviceScaleFactor: 1
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    try {
      const response = await page.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle", timeout: 30_000 });
      assert.equal(response?.status(), 200);
      assert.equal(new URL(page.url()).pathname, "/dashboard");
      const iosNav = page.locator("[data-ios-mobile-nav]");
      const legacyNav = page.locator("[data-legacy-mobile-nav]");
      const actions = page.locator("[data-ios-mobile-actions]");
      assert.equal(await iosNav.isVisible(), scene.ios, "iOS navigation visibility");
      assert.equal(await legacyNav.isVisible(), scene.mobile && !scene.ios, "legacy navigation visibility");
      assert.equal(await actions.isVisible(), scene.ios, "iOS header actions visibility");
      assert.equal(await page.locator("html").getAttribute("data-plaivra-presentation"), scene.ios ? "ios" : null);
      if (scene.ios) {
        const links = iosNav.locator("a");
        assert.deepEqual(await links.evaluateAll(items => items.map(item => item.getAttribute("href"))), ["/dashboard", "/my-workout/plans", "/calories", "/progress"]);
        assert.equal(await iosNav.locator('a[aria-current="page"]').getAttribute("href"), "/dashboard");
        for (const element of await links.all()) {
          const box = await element.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44, "iOS tab hit target below 44px");
        }
        for (const element of await actions.locator("button").all()) {
          const box = await element.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44, "iOS header hit target below 44px");
        }
      }
      // Wait for the real mock-auth Today projection and assert DOM reading order.
      await page.locator(`[data-ios-today-layout="${scene.ios ? "ios" : "legacy"}"]`).waitFor();
      await page.locator('[aria-labelledby="today-progress"][data-nutrition-loaded="true"]').waitFor();
      const planFirst = await page.evaluate(() => {
        const plan = document.querySelector('[aria-labelledby="today-plan"]');
        const progress = document.querySelector('[aria-labelledby="today-progress"]');
        return Boolean(plan && progress && (plan.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      assert.equal(planFirst, scene.ios, "Today reading order must match the platform");
      if (scene.ios) {
        const hero = page.locator("[data-ios-today-workout]");
        assert.equal(await hero.getAttribute("data-workout-state"), "scheduled");
        assert.ok((await hero.locator("[data-ios-workout-name]").innerText()).trim().length > 0);
        const start = hero.locator("[data-ios-workout-action]");
        assert.ok((await start.getAttribute("href"))?.startsWith("/workouts/session/day/"));
        const box = await start.boundingBox();
        assert.ok(box && box.height >= 52, "Today primary action below 52px");
      }
      await page.screenshot({ path: path.join(evidenceDir, `${scene.id}-dashboard.png`) });
      if (scene.actions) {
        const quick = actions.locator("button").first();
        await quick.click();
        await page.getByRole("dialog").waitFor({ state: "visible" });
        assert.ok(await page.getByRole("dialog").getByRole("link").count() > 0, "Quick Log has no available destination");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        await actions.locator("button").last().click();
        await page.getByRole("dialog").waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        for (const destination of ["/my-workout/plans", "/calories", "/progress", "/dashboard"]) {
          await Promise.all([
            page.waitForURL(url => url.pathname === destination, { timeout: 30_000 }),
            iosNav.locator(`a[href="${destination}"]`).click()
          ]);
          await iosNav.locator(`a[href="${destination}"][aria-current="page"]`).waitFor({ state: "visible" });
          await page.screenshot({ path: path.join(evidenceDir, `${scene.id}-${destination.split("/").filter(Boolean).join("-")}.png`) });
        }
      }
      assert.equal(errors.length, 0, "uncaught page errors");
      observations.push({ id: scene.id, platform: "web-browser-emulation", passed: true });
    } catch (error) {
      observations.push({ id: scene.id, platform: "web-browser-emulation", passed: false, error: String(error.message).slice(0, 500) });
      await page.screenshot({ path: path.join(evidenceDir, `failure-${scene.id}.png`) }).catch(() => {});
    } finally {
      await context.close();
    }
  }
  return { observations, failures: observations.filter(scene => !scene.passed).length, passed: observations.every(scene => scene.passed) };
}
