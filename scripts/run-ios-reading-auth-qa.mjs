import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Use the real rendered route, not a second implementation of its markup.
// Authorization transport is mocked only in this isolated QA context.
export async function checkIosReadingAndAuthorization(page, baseUrl, evidenceDir, id) {
  await mkdir(evidenceDir, { recursive: true });
  const result = [];
  const failures = [];
  async function check(name, run) {
    try { await run(); result.push({ name, passed: true }); }
    catch (error) { failures.push(name + ": " + error.message); result.push({ name, passed: false, error: error.message }); }
  }
  async function capture(name) {
    await page.screenshot({ path: path.join(evidenceDir, id + "-" + name + ".png") });
  }
  async function scaleText(scale) {
    await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
    await page.evaluate(async () => { await document.fonts.ready; for (let i=0;i<3;i++) await new Promise(resolve=>requestAnimationFrame(resolve)); });
  }
  async function assertHeadingWords() {
    const broken = await page.locator("main h1").evaluate(heading => {
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      const failures = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const word of node.textContent.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if ([...range.getClientRects()].filter(rect => rect.width > 1).length > 1) failures.push(word[0]);
        }
      }
      return failures;
    });
    assert.deepEqual(broken, [], "heading words must not fragment at tested English text sizes");
  }
  async function openRoute(route) {
    const response = await page.goto(baseUrl + route, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    await page.waitForFunction(() => document.documentElement.dataset.plaivraPresentation === "ios");
  }
  for (const route of ["/about", "/legal/privacy", "/legal/terms", "/legal/disclaimer", "/legal/impressum"]) {
    for (const scale of [100, 200]) {
      const name = route.slice(1).replaceAll("/", "-") + "-" + scale;
      await check(name, async () => {
        await openRoute(route);
        await page.locator("main h1").waitFor();
        await scaleText(scale);
        const metrics = await page.locator("main h1").evaluate(h => {
          const b = h.getBoundingClientRect();
          return { width: b.width, top: b.top, viewport: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth };
        });
        await capture(name);
        assert.ok(metrics.width >= metrics.viewport - 42, "reading title must use available width: " + JSON.stringify(metrics));
        assert.ok(metrics.top < metrics.height * .8, "reading must start within initial viewport");
        assert.ok(metrics.scrollWidth <= metrics.viewport + 1, "no horizontal document overflow");
        await assertHeadingWords();
        await page.locator("footer").scrollIntoViewIfNeeded();
        await page.locator("footer a[href='/legal/privacy']").waitFor();
      });
    }
  }
  const route = "/oauth/authorize?continuation=fixture&scope=plaivra.full_access";
  for (const scale of [100, 200]) {
    const name = "oauth-authorize-full-" + scale;
    await check(name, async () => {
      await openRoute(route);
      await page.getByText("Requested permission groups", { exact: true }).waitFor();
      await scaleText(scale);
      const metrics = await page.locator("main").evaluate(main => {
        const overflows = [...main.querySelectorAll("*")].filter(element => {
          const b = element.getBoundingClientRect();
          return b.width > 0 && (b.left < -1 || b.right > innerWidth + 1);
        }).map(element => element.tagName + ":" + element.textContent.slice(0, 40));
        return { overflows, viewport: innerWidth };
      });
      await capture(name);
      assert.deepEqual(metrics.overflows, [], "permission identity and badges must not be clipped");
      assert.equal(await page.locator("main h1").count(), 1, "authorization has a single page heading");
      await assertHeadingWords();
      for (const label of ["Cancel", "Authorize ChatGPT"]) {
        const button = page.getByRole("button", { name: label, exact: true });
        await button.scrollIntoViewIfNeeded();
        assert.ok(await button.evaluate(element => {
          const b = element.getBoundingClientRect();
          return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth + 1 && element.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }), label + " must remain pointer-accessible");
      }
    });
  }
  await check("oauth-invalid", async () => {
    await openRoute("/oauth/authorize");
    await page.getByText("Connection request unavailable", { exact: true }).waitFor();
    await scaleText(200);
    assert.equal(await page.getByRole("button", { name: "Authorize ChatGPT", exact: true }).count(), 0);
    assert.equal(await page.locator("main h1").count(), 1);
    await capture("oauth-invalid");
  });
  await check("oauth-retry-and-deny", async () => {
    const requests = [];
    const pattern = "**/api/oauth/authorize?**";
    const handler = async route => {
      const request = route.request();
      requests.push({ method: request.method(), decision: request.postDataJSON().decision, continuation: new URL(request.url()).searchParams.get("continuation"), authenticated: Boolean(await request.headerValue("authorization")) });
      await route.fulfill({ status: requests.length === 1 ? 503 : 200, contentType: "application/json", body: JSON.stringify(requests.length === 1 ? { error: "QA authorization temporarily unavailable" } : { redirect_to: baseUrl + "/about" }) });
    };
    await page.route(pattern, handler);
    try {
      await openRoute(route);
      const approve = page.getByRole("button", { name: "Authorize ChatGPT", exact: true });
      await approve.click();
      await page.getByText("QA authorization temporarily unavailable", { exact: true }).waitFor();
      assert.ok(await approve.isEnabled());
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.waitForURL(baseUrl + "/about");
      assert.deepEqual(requests, [
        { method: "POST", decision: "approve", continuation: "fixture", authenticated: true },
        { method: "POST", decision: "deny", continuation: "fixture", authenticated: true }
      ]);
    } finally { await page.unroute(pattern, handler); }
  });
  await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
  await writeFile(path.join(evidenceDir, id + "-reading-auth-report.json"), JSON.stringify({ results: result, failures, passed: !failures.length }, null, 2));
  assert.equal(failures.length, 0, failures.join("\n"));
  return result;
}
