import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { installNutritionV1ApiFixtures } from "./run-nutrition-v1-qa.mjs";
import { checkIosReadingAndAuthorization } from "./run-ios-reading-auth-qa.mjs";

const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

// Measure route readiness rather than sleeping before screenshots.
async function captureSettledRoute(page, evidenceDir, name, { top = false } = {}) {
  if (top) await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForFunction(async () => {
    const main = document.querySelector("#main-content");
    const content = main?.querySelector("[data-ios-route-content]") ?? main?.firstElementChild;
    const heading = main?.querySelector("h1");
    if (!content || !heading || document.fonts.status !== "loaded") return false;
    const ready = () => {
      const r = heading.getBoundingClientRect();
      let opacity = 1;
      for (let e = heading; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      return opacity >= .999 && r.width > 0 && r.height > 0 ? [r.x, r.y, r.width, r.height, content.scrollHeight] : null;
    };
    const first = ready();
    if (!first) return false;
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const next = ready();
      if (!next || next.some((v, j) => Math.abs(v - first[j]) > .5)) return false;
    }
    return true;
  }, null, { timeout: 10000 });
  const metadata = await page.evaluate(() => ({
    route: location.pathname, viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
    scroll: [scrollX, scrollY], language: document.documentElement.lang,
    direction: document.documentElement.dir, theme: document.documentElement.dataset.theme,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    activeElement: document.activeElement?.tagName,
    fontSize: getComputedStyle(document.documentElement).fontSize
  }));
  if (top) assert.equal(metadata.scroll[1], 0, "initial viewport must be at page top");
  await page.screenshot({ path: path.join(evidenceDir, name + ".png") });
  await writeFile(path.join(evidenceDir, name + ".json"), JSON.stringify({
    ...metadata, ready: true, captureKind: top ? "initial-top" : "interaction",
    fixture: "deterministic-rendered-qa", head: process.env.QA_HEAD_SHA || process.env.GITHUB_SHA || null
  }, null, 2));
}

// Compare the actual rendered hero to the approved HTML's compact editorial
// surface. Real workout details remain accessible and the action remains 52px.
export async function assertCompactTrainingHero(page, heroSelector, disclosureSelector, actionSelector) {
  const metrics = await page.locator(heroSelector).evaluate((hero, selectors) => {
    const disclosure = hero.querySelector(selectors.disclosure + " button");
    const action = hero.querySelector(selectors.action);
    const style = getComputedStyle(hero);
    const a = action.getBoundingClientRect();
    const d = disclosure.getBoundingClientRect();
    return {
      gradient: style.backgroundImage,
      disclosureMinHeight: parseFloat(getComputedStyle(disclosure).minHeight),
      disclosureHeight: d.height,
      actionHeight: a.height,
      gap: d.top - a.bottom,
      width: hero.clientWidth,
      scrollWidth: hero.scrollWidth,
    };
  }, { disclosure: disclosureSelector, action: actionSelector });
  assert.match(metrics.gradient, /linear-gradient/, "use the approved Olive editorial gradient");
  assert.equal(metrics.disclosureMinHeight, 44, "compact exercise detail control retains a 44px minimum");
  assert.ok(metrics.disclosureHeight >= 44 && metrics.actionHeight >= 52, "preserve accessible targets");
  assert.ok(metrics.gap >= -1 && metrics.gap <= 10, "exercise disclosure stays close to the primary action: " + JSON.stringify(metrics));
  assert.ok(metrics.scrollWidth <= metrics.width + 1, "no hero content overflow");
  return metrics;
}

// Keep search scope visible while typing, and return focus to the search
// field when its clear action removes itself.
async function assertIosFoodSearchControls(page) {
  const search = page.locator("[data-ios-library-search] input");
  const scopes = page.locator("[data-ios-food-scopes] button");
  await scopes.first().waitFor();
  assert.equal(await scopes.count(), 4, "All, Recent, Favorites and My Foods remain available");
  assert.equal(await scopes.first().getAttribute("aria-pressed"), "true");
  const request = (q, scope) => page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/nutrition/v1/foods" &&
      url.searchParams.get("q") === q && url.searchParams.get("scope") === scope &&
      response.ok();
  });
  await Promise.all([request("", "recent"), scopes.nth(1).click()]);
  assert.equal(await scopes.nth(1).getAttribute("aria-pressed"), "true");
  await Promise.all([request("yogurt", "recent"), search.fill("yogurt")]);
  assert.equal(await scopes.count(), 4, "scope choices persist during search");
  await Promise.all([request("yogurt", "all"), scopes.first().click()]);
  assert.equal(await search.inputValue(), "yogurt", "scope change preserves query");
  const clear = page.locator("[data-ios-food-clear-search]");
  await Promise.all([request("", "all"), clear.click()]);
  assert.equal(await search.inputValue(), "");
  assert.ok(await search.evaluate(input => document.activeElement === input), "clear restores input focus");
  await clear.waitFor({ state: "detached" });
}

// The reference places the hydration metric and progress before its two
// equally weighted actions. Preserve the actual millilitre log operations.
export async function assertIosDiaryHydration(page) {
  const section = page.locator('[aria-labelledby="water-heading"]');
  await section.locator("[data-ios-diary-bar]").waitFor();
  const metrics = await section.evaluate(root => {
    const buttons = [...root.querySelectorAll("button")];
    const bar = root.querySelector("[data-ios-diary-bar]");
    const heading = root.querySelector("h2");
    const box = root.getBoundingClientRect();
    const rects = buttons.map(button => button.getBoundingClientRect());
    return {
      count: buttons.length,
      buttons: rects.map(rect => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right })),
      barBottom: bar.getBoundingClientRect().bottom,
      rootWidth: box.width,
      rootLeft: box.left,
      rootRight: box.right,
      metricSize: parseFloat(getComputedStyle(heading.nextElementSibling).fontSize),
      rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
    };
  });
  assert.equal(metrics.count, 2, "retain both water log actions");
  assert.ok(metrics.metricSize >= 24, "water amount is the focal metric");
  for (const button of metrics.buttons) {
    assert.ok(button.y >= metrics.barBottom + 6, "progress precedes both actions");
    assert.ok(button.height >= 44 && button.width >= 44, "hydration touch target");
    assert.ok(button.x >= metrics.rootLeft - 1 && button.right <= metrics.rootRight + 1, "hydration action fits card");
  }
  assert.ok(Math.abs(metrics.buttons[0].width - metrics.buttons[1].width) <= 1, "equal-width hydration actions");
  if (metrics.rootFontSize >= 30 && metrics.rootWidth <= 360) {
    assert.ok(metrics.buttons[1].y >= metrics.buttons[0].y + metrics.buttons[0].height + 6, "stack hydration controls at large text sizes");
  }
  assert.ok(metrics.scrollWidth <= metrics.clientWidth + 1, "hydration card reflows");
  return metrics;
}

async function assertHeroIntroContrast(page, heroSelector, introSelector) {
  const values = await page.locator(heroSelector).evaluate((hero, introSelector) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    const luminance = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const channels = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map(n => n / 255);
      return channels.map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
        .reduce((sum, n, index) => sum + n * [.2126, .7152, .0722][index], 0);
    };
    const heroStyle = getComputedStyle(hero);
    const backgrounds = [heroStyle.backgroundColor, ...(heroStyle.backgroundImage.match(/rgba?\([^)]*\)/g) || [])].map(luminance);
    return Array.from(hero.querySelector(introSelector).querySelectorAll(".text-muted-foreground, p.text-primary"))
      .filter(node => node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0 && node.textContent.trim())
      .map(node => {
        const foreground = luminance(getComputedStyle(node).color);
        return { label: node.textContent.trim(), ratio: Math.min(...backgrounds.map(background => (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05))) };
      });
  }, introSelector);
  assert.ok(values.length > 0, "hero has visible intro text to check");
  for (const value of values) assert.ok(value.ratio >= 4.5, "hero intro contrast below 4.5:1: " + JSON.stringify(value));
}

async function assertDomOrder(page, first, second, expected, message) {
  const observation = await page.evaluate(({ first, second }) => {
    const a = document.querySelector(first);
    const b = document.querySelector(second);
    return { present: Boolean(a && b), before: Boolean(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) };
  }, { first, second });
  assert.equal(observation.present, true, message + " — missing element");
  assert.equal(observation.before, expected, message);
}

async function checkNutritionModal(page, trigger) {
  const modal = page.locator("[data-ios-nutrition-modal]");
  await page.locator(trigger).click();
  await modal.waitFor({ state: "visible" });
  await page.waitForFunction(() => Boolean(document.activeElement?.closest("[data-ios-nutrition-modal]")));
  assert.ok(await modal.getAttribute("aria-label"), "nutrition modal needs a name");
  assert.equal(await page.evaluate(() => {
    const dialog = document.querySelector("[data-ios-nutrition-modal]");
    const nav = document.querySelector("[data-ios-mobile-nav]");
    const r = nav?.getBoundingClientRect();
    const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(dialog && hit && dialog.contains(hit));
  }), true, "navigation must not intercept modal touches");
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest("[data-ios-nutrition-modal]"))), true, "focus escaped the modal");
  }
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await page.waitForFunction(selector => document.activeElement?.matches(selector), trigger);
}

// Wait for the browser to propagate a synthetic root-font change into rem
// geometry before measuring. WebKit can update the root's computed font and
// container queries before rem-dependent descendants finish their layout.
async function waitForRootFontLayout(page, expectedSize) {
  const measured = await page.evaluate(async expected => {
    await document.fonts.ready;
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;width:1rem;height:1rem;pointer-events:none";
    document.body.append(probe);
    try {
      for (let frame = 0; frame < 60; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (Math.abs(probe.getBoundingClientRect().width - expected) < .1) break;
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return { root: parseFloat(getComputedStyle(document.documentElement).fontSize), rem: probe.getBoundingClientRect().width };
    } finally { probe.remove(); }
  }, expectedSize);
  assert.ok(Math.abs(measured.root - expectedSize) < .1 && Math.abs(measured.rem - expectedSize) < .1,
    "synthetic root-font layout did not settle: " + JSON.stringify(measured));
}

// Browser root font scaling is not iOS Dynamic Type or device certification.
async function assertScaledHeader(page, evidenceDir, name) {
  const initial = await page.evaluate(() => ({
    value: document.documentElement.style.getPropertyValue("font-size"),
    priority: document.documentElement.style.getPropertyPriority("font-size"),
    size: parseFloat(getComputedStyle(document.documentElement).fontSize)
  }));
  try {
    await page.evaluate(size => document.documentElement.style.setProperty("font-size", size * 2 + "px", "important"), initial.size);
    await waitForRootFontLayout(page, initial.size * 2);
    const observation = await page.evaluate(() => {
      const header = document.querySelector("[data-ios-mobile-header]");
      const controls = [...header.querySelectorAll("a,button")].filter(element => element.getBoundingClientRect().width > 0);
      const rects = controls.map(element => {
        const r = element.getBoundingClientRect();
        return { label: element.getAttribute("aria-label") || element.textContent.trim(), left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height };
      });
      const overlaps = rects.flatMap((a,i) => rects.slice(i+1).filter(b => Math.min(a.right,b.right)-Math.max(a.left,b.left) > 1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top) > 1).map(b => [a.label,b.label]));
      const library = document.querySelector("[data-ios-library-header]");
      const search = library?.querySelector("[data-ios-library-search]");
      const actions = library?.querySelector("[data-ios-library-actions]");
      const rect = element => {
        const r = element.getBoundingClientRect();
        return { width: r.width, height: r.height, top: r.top, bottom: r.bottom };
      };
      const libraryReflow = search && actions ? {
        search: rect(search),
        label: rect(search.querySelector("[data-ios-food-search-field]")),
        inputFont: parseFloat(getComputedStyle(search.querySelector("input")).fontSize),
        filter: rect(search.querySelector(":scope > button")),
        actions: rect(actions),
        creation: Array.from(actions.querySelectorAll("button"), rect)
      } : null;
      return { rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize), viewport: innerWidth, bodyWidth: document.body.scrollWidth, rects, overlaps, libraryReflow };
    });
    assert.equal(observation.rootFont, initial.size * 2, "200% root text applied");
    assert.ok(observation.bodyWidth <= observation.viewport + 1, "scaled header page overflow");
    assert.equal(observation.rects.length, 4, "scaled header must keep all four controls");
    for (const rect of observation.rects) assert.ok(rect.width >= 44 && rect.height >= 44 && rect.left >= -.5 && rect.right <= observation.viewport + .5, "scaled header hit area " + JSON.stringify(rect));
    assert.deepEqual(observation.overlaps, [], "scaled header controls overlap");
    const tabs = await page.locator("[data-ios-mobile-nav]").evaluate(nav => {
      const bounds = nav.getBoundingClientRect();
      return Array.from(nav.querySelectorAll("a"), link => {
        const box = link.getBoundingClientRect();
        const label = link.querySelector("span");
        const range = document.createRange();
        range.selectNodeContents(label);
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width && rect.height);
        return {
          href: link.getAttribute("href"),
          selected: link.getAttribute("aria-current") === "page",
          lines: new Set(rects.map(rect => Math.round(rect.top))).size,
          fits: rects.every(rect => rect.left >= box.left - .5 && rect.right <= box.right + .5 && rect.top >= box.top - .5 && rect.bottom <= box.bottom + .5),
          target: box.width >= 44 && box.height >= 44,
          contained: box.top >= bounds.top - .5 && box.bottom <= bounds.bottom + .5 && box.left >= bounds.left - .5 && box.right <= bounds.right + .5
        };
      });
    });
    assert.deepEqual(tabs.map(tab => tab.href), ["/dashboard", "/my-workout/plans", "/calories", "/progress"]);
    assert.equal(tabs.filter(tab => tab.selected).length, 1, "scaled navigation retains selected route");
    assert.ok(tabs.every(tab => tab.lines === 1 && tab.fits && tab.target && tab.contained), "scaled tab labels and touch targets fit without splitting words");
    if (new URL(page.url()).pathname === "/calories/food-hub") assert.ok(observation.libraryReflow, "scaled food library controls are present");
    if (observation.libraryReflow) {
      const library = observation.libraryReflow;
      assert.ok(library.label.width >= library.search.width - 1, "scaled food search must have its own row");
      assert.ok(library.inputFont >= observation.rootFont, "food search input must scale with text");
      assert.ok(library.filter.width >= library.search.width - 1, "scaled food filters must have their own row");
      assert.equal(library.creation.length, 2, "scan and create actions retained");
      for (const action of library.creation) assert.ok(action.width >= library.actions.width - 1 && action.height >= 44, "scaled food action full row and target");
      assert.ok(library.filter.top >= library.label.bottom && library.creation[1].top >= library.creation[0].bottom, "scaled food controls do not overlap");
    }
    await captureSettledRoute(page, evidenceDir, name + "-root-text-200", { top: true });
    await writeFile(path.join(evidenceDir, name + "-root-text-200-geometry.json"), JSON.stringify({ ...observation, scaleKind: "synthetic-root-font", head:process.env.QA_HEAD_SHA || process.env.GITHUB_SHA || null }, null, 2));
  } finally {
    await page.evaluate(({value,priority}) => {
      if (value) document.documentElement.style.setProperty("font-size", value, priority);
      else document.documentElement.style.removeProperty("font-size");
    }, initial);
    await waitForRootFontLayout(page, initial.size);
  }
}

async function checkScaledPlate(page, evidenceDir, name) {
  const trigger = page.locator("[data-ios-diary-add]");
  await trigger.click();
  const modal = page.locator('[data-ios-nutrition-modal="logger"]');
  await modal.waitFor();
  await modal.getByRole("button", { name: "Quick Add", exact: true }).click();
  await modal.getByPlaceholder("Name (optional)").fill("QA food with a long name");
  await modal.locator('input[type="number"]').first().fill("120");
  await modal.getByRole("button", { name: "Add to Plate", exact: true }).click();
  const dock = modal.locator("[data-ios-plate-dock]");
  await dock.waitFor();
  const rows = dock.locator("[data-ios-plate-item]");
  // Repeated Add must remain pointer-accessible as the plate grows.
  for (let item = 0; item < 5; item++) {
    await modal.getByPlaceholder("Name (optional)").fill(`QA additional food with a long name ${item + 1}`);
    await modal.locator('input[type="number"]').first().fill("20");
    await modal.getByRole("button", { name: "Add to Plate", exact: true }).click();
  }
  assert.equal(await rows.count(), 6);
  await dock.getByText(/220 kcal/).waitFor();
  const initial = await page.evaluate(() => ({
    value: document.documentElement.style.getPropertyValue("font-size"),
    priority: document.documentElement.style.getPropertyPriority("font-size"),
    size: parseFloat(getComputedStyle(document.documentElement).fontSize)
  }));
  try {
    await page.evaluate(size => document.documentElement.style.setProperty("font-size", size * 2 + "px", "important"), initial.size);
    await waitForRootFontLayout(page, initial.size * 2);
    const tools = await modal.locator("nav").evaluate(nav => {
      const n = nav.getBoundingClientRect();
      return {
        editorHeight: nav.nextElementSibling.getBoundingClientRect().height,
        buttons: Array.from(nav.querySelectorAll("button"), button => {
          const b = button.getBoundingClientRect();
          return { name: button.textContent.trim(), height: b.height, contained: b.top >= n.top - .5 && b.bottom <= n.bottom + .5 };
        })
      };
    });
    assert.equal(tools.buttons.length, 5, "all logger tools retained");
    assert.ok(tools.editorHeight >= 44 && tools.buttons.every(b => b.height >= 44 && b.contained), "logger tools must not be clipped vertically");
    const multiLog = dock.getByRole("button", { name: "Log 6 items", exact: true });
    await multiLog.scrollIntoViewIfNeeded();
    assert.ok(await multiLog.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.top >= 0 && rect.bottom <= innerHeight && button.contains(hit);
    }), "populated plate Log action remains visible and pointer-accessible");
    for (let item = 0; item < 5; item++) {
      await rows.last().getByRole("button", { name: "Remove", exact: true }).click();
    }
    assert.equal(await rows.count(), 1);
    await dock.getByText(/120 kcal/).waitFor();
    const quantity = dock.getByRole("spinbutton", { name: "Quantity for QA food with a long name" });
    await quantity.scrollIntoViewIfNeeded();
    const geometry = await dock.evaluate(d => {
      const r = d.getBoundingClientRect();
      const row = d.querySelector("[data-ios-plate-item]");
      const title = row.firstElementChild.getBoundingClientRect();
      return {
        dockOverflow: d.scrollWidth - d.clientWidth,
        rowOverflow: row.scrollWidth - row.clientWidth,
        titleWidth: title.width,
        rowWidth: row.clientWidth,
        controls: Array.from(d.querySelectorAll("button,input"), e => {
          const b = e.getBoundingClientRect();
          return { name: e.getAttribute("aria-label") || e.textContent.trim(), width: b.width, height: b.height, contained: b.left >= r.left - .5 && b.right <= r.right + .5 };
        })
      };
    });
    assert.ok(geometry.dockOverflow <= 1 && geometry.rowOverflow <= 1, "plate must not overflow horizontally");
    assert.ok(geometry.titleWidth >= geometry.rowWidth - 1, "plate food name has its own row");
    assert.equal(geometry.controls.length, 3, "Log, Quantity and Remove retained");
    for (const control of geometry.controls) assert.ok(control.name && control.width >= 44 && control.height >= 44 && control.contained, "scaled plate target: " + JSON.stringify(control));
    await quantity.fill("2");
    await dock.getByText(/240 kcal/).waitFor();
    await dock.getByRole("button", { name: "Log 1 item", exact: true }).scrollIntoViewIfNeeded();
    assert.ok(await dock.getByRole("button", { name: "Log 1 item", exact: true }).isEnabled());
    await page.screenshot({path: path.join(evidenceDir, name + "-plate-root-text-200.png")});
    await writeFile(path.join(evidenceDir, name + "-plate-root-text-200-geometry.json"), JSON.stringify({...geometry, scaleKind: "synthetic-root-font"}, null, 2));
    await dock.getByRole("button", { name: "Remove", exact: true }).click();
    await dock.waitFor({state: "hidden"});
  } finally {
    await page.evaluate(({value,priority}) => {
      if (value) document.documentElement.style.setProperty("font-size", value, priority);
      else document.documentElement.style.removeProperty("font-size");
    }, initial);
    await waitForRootFontLayout(page, initial.size);
  }
  await modal.getByRole("button", { name: "Close logger", exact: true }).click();
  await modal.waitFor({state: "hidden"});
  await page.waitForFunction(() => document.activeElement?.matches("[data-ios-diary-add]"));

  // Explicitly removing the last item must not resurrect the previous draft.
  await trigger.click();
  await modal.waitFor();
  await modal.getByRole("button", { name: "Quick Add", exact: true }).click();
  assert.equal(await dock.count(), 0, "cleared Plate must remain empty when reopened");
  await modal.getByRole("button", { name: "Close logger", exact: true }).click();
  await modal.waitFor({state: "hidden"});
  await page.waitForFunction(() => document.activeElement?.matches("[data-ios-diary-add]"));
}

async function checkRecipeCreationMenu(page) {
  const trigger = page.locator("[data-ios-recipe-actions] button[aria-haspopup=menu]");
  await trigger.click();
  const menu = page.getByRole("menu");
  await menu.waitFor();
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["Create manually", "Create with ChatGPT", "Import with ChatGPT"]);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.matches("[data-ios-recipe-actions] button[aria-haspopup=menu]"));
}

async function checkPlanEditorScope(page, scene, baseUrl, evidenceDir) {
  const fixture = JSON.parse(await readFile(new URL("../lib/fixtures/train-mock-contract.json", import.meta.url), "utf8"));
  const planPath = "/my-workout/plans/" + fixture.planIds.active + "/edit";
  const dayPath = "/my-workout/day/" + fixture.activeDayId;
  await page.goto(baseUrl + dayPath, { waitUntil: "networkidle" });
  await page.waitForURL(url => url.pathname === planPath && url.searchParams.get("day") === fixture.activeDayId);
  const panel = page.locator("[data-phase4b-plan-muscle-load]").first();
  const current = panel.getByRole("button", { name: "Current day", exact: true });
  const entire = panel.getByRole("button", { name: "Entire plan", exact: true });
  await current.waitFor();
  await entire.waitFor();
  assert.equal(await current.getAttribute("aria-pressed"), "true");
  assert.equal(await entire.getAttribute("aria-pressed"), "false");
  for (const control of [current, entire]) {
    const box = await control.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= (scene.ios ? 44 : 40), "plan muscle scope touch target");
  }
  if (scene.actions) {
    await entire.click();
    assert.equal(await entire.getAttribute("aria-pressed"), "true");
    assert.equal(await current.getAttribute("aria-pressed"), "false");
    await current.click();
    assert.equal(await entire.getAttribute("aria-pressed"), "false");
    assert.equal(await current.getAttribute("aria-pressed"), "true");
  }
  await captureSettledRoute(page, evidenceDir, scene.id + "-plan-editor", { top: true });
  if (scene.actions) {
    await page.goto(baseUrl + dayPath + "/add-exercise", { waitUntil: "networkidle" });
    await page.waitForURL(url => url.pathname === planPath && url.searchParams.get("day") === fixture.activeDayId && url.searchParams.get("picker") === "exercise");
    const picker = page.getByRole("dialog", { name: "Add exercises to " + fixture.activeDayName });
    await picker.waitFor();
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });
    assert.equal(await current.getAttribute("aria-pressed"), "true", "closing picker preserves editor scope");
  }
}

async function checkTrainStatusRefresh(page) {
  const hero = page.locator("[data-train-today-card]");
  const action = hero.getByRole("link", { name: "Start workout", exact: true });
  const pending = hero.getByRole("button", { name: "Checking status…", exact: true });
  const disclosure = hero.locator("[data-ios-train-preview-disclosure] button").first();
  const preview = hero.locator("[data-ios-train-exercise-preview]");
  const week = page.locator("[data-train-week]");
  await action.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const geometry = async () => {
    const [heroBox, weekBox] = await Promise.all([hero.boundingBox(), week.boundingBox()]);
    assert.ok(heroBox && weekBox, "Train geometry must be available");
    return { heroHeight: heroBox.height, weekTop: weekBox.y };
  };
  // Delay only the actual open-session read, leaving the other fixtures intact.
  // This guarantees that checking status is observed, not skipped by a fast API.
  const pattern = url => url.pathname === "/rest/v1/workout_sessions" && url.searchParams.get("status") === "eq.started";
  for (const expanded of [false, true]) {
    if (expanded) await disclosure.click();
    assert.equal(await disclosure.getAttribute("aria-expanded"), String(expanded));
    const rows = await preview.locator("li").allTextContents();
    assert.ok(rows.length > 0, "exercise detail fixture is populated");
    const before = await geometry();
    const href = await action.getAttribute("href");
    let release;
    const barrier = new Promise(resolve => { release = resolve; });
    let requests = 0;
    const pendingResponses = [];
    const handler = route => {
      requests++;
      const response = barrier.then(() => route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "content-range": "0-0/0", "x-plaivra-qa-fixture": "empty-v1" },
        body: "[]"
      }));
      pendingResponses.push(response);
      return response;
    };
    await page.route(pattern, handler);
    try {
      await page.evaluate(() => window.dispatchEvent(new Event("plaivra:active-workout-changed")));
      await pending.waitFor();
      assert.ok(await pending.isDisabled(), "checking cannot start an unverified workout");
      assert.equal(await action.count(), 0, "no executable workout link during checking");
      assert.equal(await disclosure.getAttribute("aria-expanded"), String(expanded), "preserve disclosure state during refresh");
      assert.equal(await preview.isVisible(), expanded);
      assert.deepEqual(await preview.locator("li").allTextContents(), rows);
      const during = await geometry();
      assert.ok(Math.abs(during.heroHeight - before.heroHeight) <= 1, "Train hero shifts during status refresh");
      assert.ok(Math.abs(during.weekTop - before.weekTop) <= 1, "weekly section shifts during status refresh");
    } finally {
      release();
      await Promise.all(pendingResponses);
      await page.unroute(pattern, handler);
    }
    await action.waitFor();
    assert.ok(requests > 0, "actual open-session read was delayed");
    assert.equal(await action.getAttribute("href"), href);
    assert.equal(await disclosure.getAttribute("aria-expanded"), String(expanded));
    const after = await geometry();
    assert.ok(Math.abs(after.heroHeight - before.heroHeight) <= 1);
    assert.ok(Math.abs(after.weekTop - before.weekTop) <= 1);
    if (expanded) await disclosure.click();
  }
}

// Match the approved preview's canvas-based functional toolbar; glass is
// reserved for its interactive controls rather than a full-width white band.
export async function assertIosCanvasHeader(page) {
  const appearance = await page.locator("[data-ios-app-header]").evaluate(header => {
    const shell = header.closest("[data-app-shell]");
    const style = getComputedStyle(header);
    return {
      canvas: getComputedStyle(shell).backgroundColor,
      header: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      backdrop: style.backdropFilter || style.webkitBackdropFilter || "none",
    };
  });
  assert.equal(appearance.header, appearance.canvas, "iOS toolbar must match the theme canvas");
  assert.equal(appearance.backgroundImage, "none", "no decorative top banner");
  assert.equal(appearance.backdrop, "none", "reserve glass blur for individual controls");
}

async function assertShellHeader(page, scene) {
  const header = page.locator("[data-ios-app-header]");
  assert.equal(await header.isVisible(), scene.mobile, "only mobile functional header remains");
  assert.equal(await page.locator("[data-app-shell] > aside").isVisible(), !scene.mobile, "desktop sidebar remains");
  if (!scene.mobile) {
    const main = await page.locator("#main-content").boundingBox();
    assert.ok(main && Math.abs(main.y) <= 1, "desktop content must not reserve a decorative top bar");
    assert.equal(await header.locator("h1").count(), 0, "shell must not provide a decorative heading");
  } else {
    assert.ok(await page.locator("[data-mobile-menu-trigger]").isVisible(), "mobile menu preserved");
    if (scene.ios) await assertIosCanvasHeader(page);
  }
}

// Keep the full week reachable without horizontal scrolling and allow
// weekday labels to scale independently of the day number.
async function assertIosMealPlanWeekStrip(page, evidenceDir, name) {
  const strip = page.locator('[data-ios-route="/my-meal-plan"] .grid:has(> button[aria-current="date"])');
  await strip.waitFor();
  const initial = await page.evaluate(() => ({
    value: document.documentElement.style.getPropertyValue("font-size"),
    priority: document.documentElement.style.getPropertyPriority("font-size"),
    size: parseFloat(getComputedStyle(document.documentElement).fontSize)
  }));
  try {
    for (const scale of [1, 2]) {
      await page.evaluate(size => document.documentElement.style.setProperty("font-size", size + "px", "important"), initial.size * scale);
      await waitForRootFontLayout(page, initial.size * scale);
      const metrics = await strip.evaluate(root => {
        const bounds = root.getBoundingClientRect();
        const buttons = [...root.querySelectorAll(":scope > button")];
        return {
          count: buttons.length,
          selected: buttons.filter(button => button.getAttribute("aria-current") === "date").length,
          overflow: root.scrollWidth - root.clientWidth,
          font: parseFloat(getComputedStyle(document.documentElement).fontSize),
          controls: buttons.map(button => {
            const box = button.getBoundingClientRect();
            const label = button.firstElementChild;
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            return {
              label: label.textContent,
              labelWidth: text.width,
              width: box.width, height: box.height,
              contained: box.left >= bounds.left - .5 && box.right <= bounds.right + .5,
              labelContained: text.left >= box.left - .5 && text.right <= box.right + .5,
              font: parseFloat(getComputedStyle(label).fontSize),
            };
          }),
        };
      });
      await writeFile(path.join(evidenceDir, name + "-week-root-text-" + scale * 100 + "-geometry.json"), JSON.stringify(metrics, null, 2));
      assert.equal(metrics.count, 7, "all seven days remain available");
      assert.equal(metrics.selected, 1, "one selected day");
      assert.ok(metrics.overflow <= 1, "week strip does not require horizontal scrolling: " + JSON.stringify(metrics));
      for (const control of metrics.controls) {
        assert.ok(control.width >= 44 && control.height >= 44 && control.contained, "reachable week day: " + JSON.stringify(control));
        assert.ok(control.labelContained && control.font >= metrics.font * .6875 - .1, "readable scaled weekday: " + JSON.stringify(control));
      }
    }
  } finally {
    await page.evaluate(({ value, priority }) => {
      if (value) document.documentElement.style.setProperty("font-size", value, priority);
      else document.documentElement.style.removeProperty("font-size");
    }, initial);
    await waitForRootFontLayout(page, initial.size);
  }
}

async function checkDomainHierarchy(page, scene, baseUrl, evidenceDir) {
  const routes = ["/my-workout/plans", "/calories", "/my-meal-plan", "/calories/food-hub", "/my-recipes", "/settings", "/settings/nutrition-targets", "/wellness"];
  for (const route of routes) {
    const response = await page.goto(baseUrl + route, { waitUntil: "networkidle", timeout: 30_000 });
    assert.equal(response?.status(), 200);
    assert.equal(new URL(page.url()).pathname, route);
    await page.locator("[data-app-shell]").waitFor();
    await assertShellHeader(page, scene);
    const root = "[data-ios-route]";
    const title = root + " h1";
    const parentLink = page.locator("[data-ios-parent-link]");
    const expectedParent = scene.ios && ["/my-meal-plan", "/calories/food-hub", "/my-recipes"].includes(route);
    assert.equal(await parentLink.isVisible(), expectedParent, "contextual parent visibility");
    if (expectedParent) assert.equal(await parentLink.getAttribute("href"), "/calories");
    const modalTriggers = [];
    if (route === "/my-workout/plans") {
      const week = "[data-train-week]";
      const secondary = "[data-ios-train-secondary-actions]";
      const preview = page.locator("[data-ios-train-exercise-preview]");
      await page.locator(week).waitFor();
      await page.locator(secondary).waitFor();
      await assertDomOrder(page, week, secondary, scene.ios, "weekly plan before secondary creation actions");
      if (scene.ios) {
        await assertHeroIntroContrast(page, "[data-train-today-card][data-ios-train-has-workout=true]", "[data-ios-train-hero-intro]");
        await assertCompactTrainingHero(page, "[data-train-today-card][data-ios-train-has-workout=true]", "[data-ios-train-preview-disclosure]", "[data-ios-train-hero-actions] a");
        const navTop = (await page.locator("[data-ios-mobile-nav]").boundingBox())?.y;
        const weekTop = (await page.locator(week).boundingBox())?.y;
        assert.ok(navTop !== undefined && weekTop !== undefined && weekTop < navTop, "weekly plan must begin above floating navigation");
        const disclosure = page.locator("[data-ios-train-preview-disclosure] button").first();
        assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
        assert.ok(!(await preview.isVisible()), "exercise preview initially collapsed");
        if (scene.actions) {
          const exerciseCount = await preview.locator("li").count();
          assert.ok(exerciseCount > 0, "exercise preview retains real fixture rows");
          await disclosure.click();
          assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
          assert.ok(await preview.isVisible(), "exercise details can be expanded");
          assert.equal(await preview.locator("li").count(), exerciseCount);
          await disclosure.click();
          assert.ok(!(await preview.isVisible()), "exercise details can be collapsed");
          await checkTrainStatusRefresh(page);
        }
      } else {
        assert.ok(await preview.isVisible(), "legacy preview remains expanded");
      }
    }
    if (route === "/my-meal-plan") {
      const summary = "#planned-nutrition-heading";
      await page.locator(summary).waitFor();
      await assertDomOrder(page, summary, "[data-ios-meal-plan-week-management]", scene.ios, "planned nutrition before week utilities");
      await assertDomOrder(page, summary, "[data-ios-meal-plan-day-actions]", scene.ios, "planned nutrition before day utilities");
      const slots = "[data-ios-meal-plan-slots]";
      await page.locator(slots).waitFor();
      await assertDomOrder(page, slots, "[data-ios-meal-plan-week-management]", scene.ios, "iOS meal slots before secondary week management");
      assert.ok(await page.locator(slots + " [data-ios-meal-slot]").count() >= 4, "core meal slots remain available");
      if (scene.ios) {
        const labels = await page.locator(slots + " [data-ios-meal-slot-copy] > p:first-child").evaluateAll(nodes =>
          nodes.map(node => ({ whiteSpace: getComputedStyle(node).whiteSpace, overflow: getComputedStyle(node).overflowX })));
        assert.ok(labels.length > 0, "populated meal fixture");
        assert.ok(labels.every(label => label.whiteSpace === "normal" && label.overflow === "visible"), "planned meal names can wrap without clipping");
      }
      assert.equal(await page.locator("[data-ios-meal-plan-week-management] select").count(), 1);
      assert.equal(await page.locator("[data-ios-meal-plan-week-management] button").count(), 1);
      const planProgress = page.locator("[data-ios-meal-plan-progress]");
      assert.equal(await planProgress.count(), scene.ios ? 1 : 0, "planned target progress is iOS-only for the complete fixture");
      if (scene.ios) {
        const progress = await planProgress.evaluate(element => ({
          value: element.value, max: element.max, text: element.getAttribute("aria-valuetext"),
          width: element.getBoundingClientRect().width
        }));
        assert.ok(progress.max > 0 && progress.value >= 0 && progress.value <= progress.max && progress.width > 0, "planned progress uses a finite target and valid fill");
        assert.equal(progress.text, await page.locator(summary).textContent(), "accessible progress preserves planned energy headline");
        const navTop = (await page.locator("[data-ios-mobile-nav]").boundingBox())?.y;
        const summaryTop = (await page.locator(summary).boundingBox())?.y;
        assert.ok(navTop !== undefined && summaryTop !== undefined && summaryTop < navTop, "planned nutrition headline above floating navigation");
        await assertIosMealPlanWeekStrip(page, evidenceDir, scene.id + "-domain-my-meal-plan");
      }
    }
    if (route === "/settings") {
      const connection = 'a[data-ios-settings-row][href="/settings/connections"]';
      const setup = "[data-ios-settings-setup]";
      await page.locator(connection).waitFor();
      await page.locator(setup).waitFor();
      await assertDomOrder(page, connection, setup, scene.ios, "trust settings before setup status on iOS");
      assert.equal(await page.locator(setup).count(), 1, "setup status retained");
      assert.equal(await page.locator('a[data-ios-settings-row][href="/settings/data-privacy"]').count(), 1);
    }

    if (route === "/calories" || route === "/my-meal-plan") {
      const manager = "[data-ios-saved-meals-utility] > button";
      await page.locator(manager).waitFor();
      assert.equal(await page.locator(manager).count(), 1, "saved meals must have one launcher");
      await assertDomOrder(page, title, manager, scene.ios, "saved-meal utility reading order");
      if (route === "/calories" && scene.ios) {
        await page.locator("#actual-heading").waitFor();
        await assertIosDiaryHydration(page);
        await assertDomOrder(page, "#actual-heading", manager, true, "energy must precede utility");
        const box = await page.locator("[data-ios-diary-add]").boundingBox();
        assert.ok(box && box.height >= 52, "diary primary action below 52px");
        if (scene.actions) modalTriggers.push("[data-ios-diary-add]");
      }
      if (scene.actions) modalTriggers.push(manager);
    }
    if (route === "/calories/food-hub") {
      await page.locator("[data-ios-library-search] input").waitFor();
      await assertDomOrder(page, "[data-ios-library-search] input", "[data-ios-library-actions] button", scene.ios, "food library search reading order");
      if (scene.ios && scene.actions) await assertIosFoodSearchControls(page);
      if (scene.actions) {
        modalTriggers.push("[data-ios-library-actions] button:last-child");
        modalTriggers.push("[data-ios-library-actions] button:first-child");
      }
    }
    if (route === "/my-recipes") {
      await page.locator("[data-ios-recipe-search] input").waitFor();
      await assertDomOrder(page, "[data-ios-recipe-search] input", "[data-ios-recipe-actions] button", scene.ios, "recipe search reading order");
    }
    if (route === "/settings" && scene.ios) {
      await page.locator("[data-ios-profile-avatar]").waitFor();
      const profile = await page.evaluate(() => {
        const avatar = document.querySelector("[data-ios-profile-avatar]");
        const name = document.querySelector("[data-ios-profile-name]");
        return { radius: getComputedStyle(avatar).borderTopLeftRadius, nameWrap: getComputedStyle(name).whiteSpace };
      });
      assert.equal(profile.radius, "50%", "profile avatar should be circular");
      assert.equal(profile.nameWrap, "normal", "profile name must not truncate");
    }
    if (route === "/settings/nutrition-targets") {
      const expected = [/^Calories \(.*\)$/, /^Protein \(g\)$/, /^Carbs \(g\)$/, /^Fat \(g\)$/, /^Water \(.*\)$/];
      await page.getByRole("spinbutton", { name: expected[0] }).waitFor();
      const fields = page.locator("main input[type=number]");
      assert.equal(await fields.count(), expected.length);
      const headingLevels = await page.locator("#main-content h1, #main-content h2, #main-content h3").filter({ visible: true }).evaluateAll(nodes => nodes.map(node => Number(node.tagName.slice(1))));
      assert.deepEqual(headingLevels, [1, 2, 2], "target section headings must follow page h1 without skipping levels");

      const ids = await fields.evaluateAll(nodes => nodes.map(node => node.id));
      assert.ok(ids.every(Boolean) && new Set(ids).size === expected.length, "nutrition target input IDs must be unique");
      for (const [index, name] of expected.entries()) {
        const field = page.getByRole("spinbutton", { name });
        assert.equal(await field.count(), 1, "nutrition target field must have a unique accessible name");
        const label = await fields.nth(index).evaluate(node => Array.from(node.labels || [], label => label.textContent.trim()));
        assert.equal(label.length, 1, "nutrition target field must have an associated visible label");
        assert.match(label[0], name);
      }
    }
    if (route === "/wellness" && scene.ios) {
      await page.locator("[data-ios-wellness-group]").waitFor();
      assert.equal(await page.locator("[data-ios-wellness-group] [data-ios-wellness-row]").count(), 5);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, route + " horizontal overflow");
    if (route === "/calories" || route === "/calories/food-hub") {
      assert.equal(await page.getByRole("main").count(), 1, "nutrition route has only the shell main landmark");
      assert.equal(await page.locator("#main-content [data-nutrition-page]").count(), 1);
    }
    const name = scene.id + "-domain-" + route.slice(1).replaceAll("/", "-");
    await captureSettledRoute(page, evidenceDir, name, { top: true });
    if (scene.ios && route === "/calories/food-hub") await assertScaledHeader(page, evidenceDir, name);
    if (scene.ios && route === "/calories") await checkScaledPlate(page, evidenceDir, name);
    if (scene.ios && scene.actions && route === "/my-recipes") {
      await checkRecipeCreationMenu(page);
      await captureSettledRoute(page, evidenceDir, name + "-after-menu");
    }
    for (const [index, trigger] of modalTriggers.entries()) {
      await checkNutritionModal(page, trigger);
      await captureSettledRoute(page, evidenceDir, name + "-after-modal-" + index);
    }
  }
}

// Whole-word readability for ordinary route titles, not merely page overflow.
async function assertAdaptivePageHeading(page, evidenceDir, name) {
  const heading = page.locator("[data-ios-page-heading] h1");
  const metrics = await heading.evaluate(element => {
    const node = element.firstChild;
    const broken = [];
    for (const word of node.textContent.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top)));
      if (lines.size > 1) broken.push(word[0]);
    }
    const content = element.closest('[data-ios-route-content="standard"]');
    const gutter = content ? parseFloat(getComputedStyle(content).paddingInlineStart) : null;
    return { text: element.textContent, broken, size: parseFloat(getComputedStyle(element).fontSize), rootSize: parseFloat(getComputedStyle(document.documentElement).fontSize), width: element.clientWidth, scrollWidth: element.scrollWidth, gutter, viewport: innerWidth };
  });
  assert.ok(metrics.broken.length === 0 && metrics.size >= 1.375 * metrics.rootSize - .1 && metrics.scrollWidth <= metrics.width + 1, "adaptive heading readability: " + JSON.stringify(metrics));
  const maxGutter = metrics.viewport >= 640 ? 24 : metrics.viewport <= 355 ? 16 : 20;
  assert.ok(metrics.gutter !== null && metrics.gutter <= maxGutter + .1, "adaptive content inset: " + JSON.stringify(metrics));
  await writeFile(path.join(evidenceDir, name + "-heading.json"), JSON.stringify(metrics, null, 2));
}

// Read-only tracker evidence on actual routes. The seeded records exist only
// inside this mock-auth browser context and never reach production storage.
async function checkIosWellnessRoutes(page, scene, baseUrl, evidenceDir) {
  const longName = "Wellness tracking entry — " + "LongUnbrokenLabel".repeat(4);
  const date = await page.evaluate(() => new Date().toLocaleDateString("en-CA"));
  const stamped = { id: "00000000-0000-4000-8000-000000000033", user_id: "00000000-0000-4000-8000-000000000001", created_at: `${date}T08:00:00Z`, updated_at: `${date}T08:00:00Z` };
  const records = {
    fitness_habits: { ...stamped, habit_date: date, name: longName, notes: "QA only", completed: false },
    supplement_logs: { ...stamped, supplement_date: date, name: longName, dose: "User-entered dose", time: "08:00", reminder: "QA only", taken_today: false },
    daily_fit_tasks: { ...stamped, task_date: date, title: longName, notes: "QA only", completed: false },
    sleep_recovery_logs: { ...stamped, log_date: date, hours_slept: 7, sleep_quality: "good", recovery_level: "3", fatigue_level: "2", soreness_level: "2", notes: longName },
    water_logs: { ...stamped, log_date: date, amount_ml: 1250 }
  };
  const pattern = url => url.hostname.endsWith(".supabase.co") && Object.hasOwn(records, url.pathname.split("/").at(-1));
  const handler = async route => {
    const request = route.request();
    assert.equal(request.method(), "GET", "read-only wellness QA must not mutate tracker records");
    const key = new URL(request.url()).pathname.split("/").at(-1);
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-0/1", "x-plaivra-qa-fixture": "wellness-read-only" }, body: JSON.stringify([records[key]]) });
  };
  await page.route(pattern, handler);
  try {
    for (const [route, fieldCount] of [["/hydration", 1], ["/habits", 2], ["/supplements", 4], ["/sleep-recovery", 10], ["/daily-fit-tasks", 2]]) {
      const response = await page.goto(baseUrl + route, { waitUntil: "networkidle", timeout: 30000 });
      assert.equal(response?.status(), 200);
      assert.equal(new URL(page.url()).pathname, route);
      const root = page.locator("[data-ios-route]");
      const hydration = route === "/hydration";
      const selector = hydration ? "[data-ios-hydration-content]" : "[data-ios-wellness-tracker]";
      const form = root.locator(selector);
      await form.locator("input").first().waitFor();
      const fieldSelector = hydration ? "[data-ios-hydration-manual] input" : "[data-ios-wellness-field] :is(input, select)";
      assert.equal(await form.locator(fieldSelector).count(), fieldCount, route + " form fields retained");
      if (!hydration) await form.locator("[data-ios-wellness-row-card]").first().waitFor();
      for (const scale of [100, 200]) {
        await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
        await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
        const metrics = await form.evaluate((element, selector) => {
          const box = element.getBoundingClientRect();
          const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const fields = [...element.querySelectorAll(selector)].map(field => {
            const r = field.getBoundingClientRect();
            return { name: field.getAttribute("aria-label") || [...(field.labels || [])].map(label => label.textContent.trim()).join(" "), width: r.width, height: r.height, size: parseFloat(getComputedStyle(field).fontSize), contained: r.left >= box.left - 1 && r.right <= box.right + 1 };
          });
          const week = [...element.querySelectorAll("[data-ios-hydration-week]")].find(node => node.getBoundingClientRect().width > 0);
          return { rootSize, fields, week: week ? { count: week.children.length, width: week.clientWidth, scrollWidth: week.scrollWidth, contained: [...week.children].every(node => node.getBoundingClientRect().left >= week.getBoundingClientRect().left - 1 && node.getBoundingClientRect().right <= week.getBoundingClientRect().right + 1) } : null };
        }, fieldSelector);
        assert.ok(metrics.fields.every(field => field.name && field.width >= 44 && field.height >= 44 && field.size >= metrics.rootSize - .5 && field.contained), route + " field association/geometry: " + JSON.stringify(metrics));
        if (hydration) {
          assert.ok(metrics.week?.count === 7 && metrics.week.contained && metrics.week.scrollWidth <= metrics.week.width + 1, "all seven hydration days reflow: " + JSON.stringify(metrics.week));
          const buttons = form.locator("[data-ios-hydration-quick] button");
          assert.equal(await buttons.count(), 4);
          for (const button of await buttons.all()) {
            const b = await button.boundingBox();
            assert.ok(b && b.width >= 44 && b.height >= 56, "quick add target");
          }
        } else {
          const row = form.locator("[data-ios-wellness-row-card]").first();
          const menu = row.locator("details");
          if (await menu.count()) {
            await menu.locator("summary").click();
            const edit = menu.getByRole("button", { name: "Edit", exact: true });
            const remove = menu.getByRole("button", { name: "Delete", exact: true });
            for (const button of [edit, remove]) {
              await button.scrollIntoViewIfNeeded();
              assert.ok(await button.evaluate(node => {
                const r = node.getBoundingClientRect(), parent = node.closest("[data-ios-wellness-row-card]").getBoundingClientRect();
                return r.width >= 44 && r.height >= 44 && r.left >= parent.left - 1 && r.right <= parent.right + 1 && r.bottom <= parent.bottom + 1;
              }), route + " inline menu remains within row");
            }
            await menu.locator("summary").click();
          }
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + " horizontal page overflow");
        const name = scene.id + "-wellness-" + route.slice(1) + "-" + scale;
        if (route === "/supplements") await assertAdaptivePageHeading(page, evidenceDir, name);
        await captureSettledRoute(page, evidenceDir, name, { top: true });
        await writeFile(path.join(evidenceDir, name + "-geometry.json"), JSON.stringify(metrics, null, 2));
      }
      await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
      await waitForRootFontLayout(page, 16);
    }
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
  }
}

// Exercise the real read-only settings controls, including logical switch
// alignment, without changing any persisted preference or account state.
async function checkIosSettingsChildren(page, scene, baseUrl, evidenceDir) {
  for (const [route, selectCount] of [["/settings/preferences", 10], ["/settings/reminders", 7], ["/settings/account", 0]]) {
    const response = await page.goto(baseUrl + route, { waitUntil: "networkidle", timeout: 30000 });
    assert.equal(response?.status(), 200);
    assert.equal(new URL(page.url()).pathname, route);
    const content = page.locator("[data-ios-settings-child-content]");
    await content.waitFor();
    const selects = content.locator("[data-ios-settings-select-row] select");
    if (selectCount) await selects.first().waitFor();
    assert.equal(await selects.count(), selectCount, route + " settings select count");
    if (route === "/settings/account") {
      const links = content.locator("[data-ios-settings-child-link]");
      await links.first().waitFor();
      assert.deepEqual(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href"))), ["/profile", "/onboarding?edit=true&returnTo=%2Fsettings%2Faccount"], "account navigation destinations unchanged");
    } else await content.locator("[data-ios-settings-toggle-row]").first().waitFor();
    const initialDir = await page.evaluate(() => document.documentElement.getAttribute("dir"));
    try {
      for (const scale of [100, 200]) {
        await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
        await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
        const metrics = await content.evaluate(element => {
          const box = element.getBoundingClientRect();
          const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const controls = [...element.querySelectorAll("[data-ios-settings-select-row] select, [data-ios-settings-child-link]")].map(node => {
            const r = node.getBoundingClientRect();
            return { tag: node.tagName, name: node.tagName === "SELECT" ? node.getAttribute("aria-label") : node.textContent.trim(), width: r.width, height: r.height, size: parseFloat(getComputedStyle(node).fontSize), contained: r.left >= box.left - 1 && r.right <= box.right + 1 };
          });
          return { rootSize, controls };
        });
        assert.ok(metrics.controls.every(control => control.name && control.width >= 44 && control.height >= 44 && control.contained && (control.tag !== "SELECT" || control.size >= metrics.rootSize - .5)), route + " settings control geometry: " + JSON.stringify(metrics));
        for (const direction of ["ltr", "rtl"]) {
          await page.evaluate(direction => { document.documentElement.dir = direction; }, direction);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const knobs = await content.locator("[data-ios-settings-toggle-row]").evaluateAll(nodes => nodes.map(node => {
            const track = node.querySelector("[data-ios-settings-toggle-track]").getBoundingClientRect();
            const thumb = node.querySelector("[data-ios-settings-toggle-thumb]").getBoundingClientRect();
            const row = node.getBoundingClientRect();
            const rtl = document.documentElement.dir === "rtl";
            const on = node.getAttribute("aria-pressed") === "true";
            const shouldBeRight = on !== rtl;
            return { on, rtl, contained: thumb.left >= track.left && thumb.right <= track.right, correctSide: shouldBeRight === (thumb.left + thumb.width / 2 > track.left + track.width / 2), target: row.width >= 44 && row.height >= 44 };
          }));
          assert.ok(knobs.every(knob => knob.rtl === (direction === "rtl") && knob.contained && knob.correctSide && knob.target), route + " settings toggle alignment: " + JSON.stringify(knobs));
        }
        await page.evaluate(dir => { if (dir === null) document.documentElement.removeAttribute("dir"); else document.documentElement.dir = dir; }, initialDir);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + " horizontal page overflow");
        const name = scene.id + "-settings-child-" + route.split("/").at(-1) + "-" + scale;
        if (route === "/settings/preferences") await assertAdaptivePageHeading(page, evidenceDir, name);
        await captureSettledRoute(page, evidenceDir, name, { top: true });
        await writeFile(path.join(evidenceDir, name + "-geometry.json"), JSON.stringify(metrics, null, 2));
      }
    } finally {
      await page.evaluate(dir => { document.documentElement.style.removeProperty("font-size"); if (dir === null) document.documentElement.removeAttribute("dir"); else document.documentElement.dir = dir; }, initialDir);
      await waitForRootFontLayout(page, 16);
    }
  }
}

// Verify current access from a controlled read-only billing response. Do not
// call the portal or simulate a real payment/subscription operation.
async function checkIosSubscriptionAccess(page, scene, baseUrl, evidenceDir) {
  const longKey = "qa.capability." + "LongUnbrokenIdentifier".repeat(4);
  let response = { status: 503, body: { error: "QA access unavailable" } };
  let requests = 0;
  const pattern = url => ["/api/billing/entitlements", "/api/billing/stripe/portal"].includes(url.pathname);
  const handler = async route => {
    assert.equal(new URL(route.request().url()).pathname, "/api/billing/entitlements", "no billing portal operation in read-only QA");
    assert.equal(route.request().method(), "GET");
    requests++;
    await route.fulfill({ status: response.status, contentType: "application/json", body: JSON.stringify(response.body) });
  };
  await page.route(pattern, handler);
  try {
    assert.equal((await page.goto(baseUrl + "/settings/subscription", { waitUntil: "networkidle", timeout: 30000 }))?.status(), 200);
    const access = page.locator("[data-ios-subscription-access]");
    const refresh = access.getByRole("button", { name: "Refresh access", exact: true });
    const manage = access.getByRole("button", { name: "Manage billing", exact: true });
    const empty = access.getByText("No paid entitlement is recorded", { exact: false });
    await access.getByText("QA access unavailable", { exact: true }).waitFor();
    assert.equal(await empty.count(), 0, "unverified data is not an empty account");
    assert.equal(await manage.count(), 0);
    await access.scrollIntoViewIfNeeded();
    await captureSettledRoute(page, evidenceDir, scene.id + "-subscription-failed", { top: false });
    response = { status: 200, body: { entitlements: [
      { capability_key: longKey, state: "active", source_provider: "stripe", access_active: true },
      { capability_key: "qa.other", state: "expired", source_provider: null, access_active: false }
    ] } };
    await refresh.click();
    const rows = access.locator("[data-ios-entitlement-row]");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2);
    assert.equal(await manage.count(), 1);
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await access.evaluate(element => {
        const box = element.getBoundingClientRect();
        const targets = [...element.querySelectorAll("[data-ios-entitlement-row], [data-ios-entitlement-actions] button")].map(node => {
          const r = node.getBoundingClientRect();
          return { width: r.width, height: r.height, contained: r.left >= box.left - 1 && r.right <= box.right + 1, overflow: node.scrollWidth > node.clientWidth + 1 };
        });
        return { targets, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.ok(metrics.targets.every(target => target.width >= 44 && target.height >= 44 && target.contained && !target.overflow) && !metrics.overflow, "subscription rows and controls reflow: " + JSON.stringify(metrics));
      await access.scrollIntoViewIfNeeded();
      const name = scene.id + "-subscription-access-" + scale;
      await captureSettledRoute(page, evidenceDir, name, { top: false });
      await writeFile(path.join(evidenceDir, name + "-geometry.json"), JSON.stringify(metrics, null, 2));
    }
    response = { status: 200, body: {} };
    await refresh.click();
    await access.getByText("Subscription access could not be verified.", { exact: true }).waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(await manage.count(), 0);
    assert.equal(await empty.count(), 0);
    response = { status: 200, body: { entitlements: [] } };
    await refresh.click();
    await empty.waitFor();
    assert.equal(await manage.count(), 0);
    assert.ok(requests >= 4, "all four access states must request the service");
    await access.scrollIntoViewIfNeeded();
    await captureSettledRoute(page, evidenceDir, scene.id + "-subscription-empty-200", { top: false });
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
    await waitForRootFontLayout(page, 16);
  }
}

// Profile identity is authoritative, while unsaved edits stay in the form.
async function checkIosProfileEditor(page, scene, baseUrl, evidenceDir) {
  let writes = 0;
  const pattern = url => url.hostname.endsWith(".supabase.co") && url.pathname.endsWith("/profiles");
  const handler = async route => {
    if (route.request().method() === "GET") return route.fallback();
    writes++;
    await route.abort();
  };
  await page.route(pattern, handler);
  try {
    assert.equal((await page.goto(baseUrl + "/profile", { waitUntil: "networkidle", timeout: 30000 }))?.status(), 200);
    const form = page.locator("[data-ios-profile-editor]");
    const name = form.getByLabel("Full name", { exact: true });
    const email = form.getByLabel("Email", { exact: true });
    const identity = page.locator("[data-ios-profile-name]");
    const save = form.getByRole("button", { name: "Save profile", exact: true });
    await name.waitFor();
    await page.waitForFunction(() => { const input = document.getElementById("profile-name"); return input && !input.disabled && input.value.length > 1; });
    const savedName = await name.inputValue();
    const savedIdentity = await identity.textContent();
    assert.equal(await email.isDisabled(), true);
    assert.equal(await name.getAttribute("autocomplete"), "name");
    assert.equal(await save.isDisabled(), true);
    assert.equal(await page.locator("[data-ios-profile-fitness-link]").getAttribute("href"), "/onboarding?edit=true&returnTo=%2Fprofile");
    await name.fill("QA Unsaved Long Name");
    assert.equal(await identity.textContent(), savedIdentity, "draft does not replace confirmed identity");
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await form.evaluate(element => {
        const box = element.getBoundingClientRect();
        const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const controls = [...element.querySelectorAll("input, button, a")].map(node => {
          const rect = node.getBoundingClientRect();
          return { name: node.tagName === "INPUT" ? [...node.labels].map(label => label.textContent.trim()).join(" ") : node.textContent.trim(), tag: node.tagName, width: rect.width, height: rect.height, size: parseFloat(getComputedStyle(node).fontSize), contained: rect.left >= box.left - 1 && rect.right <= box.right + 1 };
        });
        return { controls, rootSize, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.equal(metrics.controls.length, 4);
      assert.ok(metrics.controls.every(control => control.name && control.width >= 44 && control.height >= 44 && control.contained && (control.tag !== "INPUT" || control.size >= metrics.rootSize - .5)) && !metrics.overflow, "profile field and action geometry: " + JSON.stringify(metrics));
      assert.equal(await name.inputValue(), "QA Unsaved Long Name");
      await form.scrollIntoViewIfNeeded();
      const evidence = scene.id + "-profile-draft-" + scale;
      await captureSettledRoute(page, evidenceDir, evidence, { top: false });
      await writeFile(path.join(evidenceDir, evidence + "-geometry.json"), JSON.stringify(metrics, null, 2));
    }
    await name.fill("X");
    await name.press("Enter");
    await form.getByRole("alert").waitFor();
    assert.equal(await name.getAttribute("aria-invalid"), "true");
    assert.ok(await name.evaluate(element => element === document.activeElement));
    assert.equal(await identity.textContent(), savedIdentity);
    await captureSettledRoute(page, evidenceDir, scene.id + "-profile-validation-200", { top: false });
    await name.fill(savedName);
    assert.equal(await save.isDisabled(), true);
    assert.equal(await form.getByRole("alert").count(), 0);
    assert.equal(writes, 0, "invalid draft never writes profile data");
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
    await waitForRootFontLayout(page, 16);
  }
}

// Edit-mode navigation intentionally never persists drafts. Exercise the real
// seven-step form through the affected native select and textarea, without
// selecting permissions or completing onboarding.
async function checkIosOnboarding(page, scene, baseUrl, evidenceDir) {
  let writes = 0;
  const tables = new Set(["onboarding_answers", "user_nutrition_preference_profiles", "user_fitness_constraints", "user_ai_permission_settings", "complete_adaptive_onboarding_v2"]);
  const pattern = url => url.pathname.startsWith("/rest/v1/") && tables.has(url.pathname.split("/").at(-1));
  const handler = async route => {
    if (["GET", "HEAD", "OPTIONS"].includes(route.request().method())) return route.fallback();
    writes++;
    await route.abort();
  };
  await page.route(pattern, handler);
  const main = page.locator('main[data-ios-route="/onboarding"]');
  const step = async number => main.locator(`[role="progressbar"][aria-valuenow="${number}"]`).waitFor();
  const next = async number => {
    await main.getByRole("button", { name: "Next", exact: true }).click();
    await step(number);
  };
  const choose = async (role, name) => main.getByRole(role, { name, exact: true }).check();
  const inspectFields = async (name, selector, { top = false } = {}) => {
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await main.locator(selector).evaluateAll(nodes => {
        const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const controls = nodes.map(node => {
          const box = node.getBoundingClientRect();
          const parent = (node.closest("[data-ios-onboarding-budget]") || node.closest("[data-ios-content-card]")).getBoundingClientRect();
          const style = getComputedStyle(node);
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const contentWidth = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
          return { id: node.id, label: [...(node.labels || [])].map(label => label.textContent.trim()).join(" "), font: parseFloat(style.fontSize), width: box.width, height: box.height,
            contained: box.left >= parent.left - 1 && box.right <= parent.right + 1 && box.left >= -1 && box.right <= innerWidth + 1,
            value: node.value, valueFits: node.tagName === "TEXTAREA" || ctx.measureText(node.value).width <= contentWidth + 1 };
        });
        return { root, controls, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      const evidence = `${scene.id}-onboarding-${name}-${scale}`;
      await writeFile(path.join(evidenceDir, evidence + "-geometry.json"), JSON.stringify(metrics, null, 2));
      if (!top) await main.locator(selector).first().evaluate(node => (node.closest("[data-ios-onboarding-budget]") || node).scrollIntoView({ block: "center", behavior: "instant" }));
      await captureSettledRoute(page, evidenceDir, evidence, { top });
      assert.ok(metrics.controls.length && !metrics.overflow && metrics.controls.every(control => control.label && control.contained && control.width >= 44 && control.height >= 44 && control.font >= metrics.root - .5 && control.valueFits), "onboarding fields scale and remain readable: " + JSON.stringify(metrics));
      // A width/overflow check alone missed broken words in the step actions.
      // At enlarged text, keep the full actions in document flow instead of
      // covering the fields. Measure each rendered word, not just its button.
      const footer = main.locator("[data-ios-onboarding-navigation]");
      await footer.scrollIntoViewIfNeeded();
      const navigation = await footer.evaluate(node => {
        const box = node.getBoundingClientRect();
        const buttons = [...node.querySelectorAll("button")].map(button => {
          const bounds = button.getBoundingClientRect();
          const words = [...button.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).flatMap(text =>
            [...text.textContent.matchAll(/\S+/gu)].map(match => {
              const range = document.createRange();
              range.setStart(text, match.index);
              range.setEnd(text, match.index + match[0].length);
              const rects = [...range.getClientRects()];
              return { word: match[0], lines: new Set(rects.map(rect => Math.round(rect.top))).size,
                contained: rects.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1) };
            }));
          return { label: button.textContent.trim(), width: bounds.width, height: bounds.height,
            font: parseFloat(getComputedStyle(button).fontSize), words,
            contained: bounds.left >= box.left - 1 && bounds.right <= box.right + 1 && bounds.left >= -1 && bounds.right <= innerWidth + 1,
            visible: bounds.top >= -1 && bounds.bottom <= innerHeight + 1 };
        });
        return { position: getComputedStyle(node).position, bottom: box.bottom, viewportHeight: innerHeight, buttons };
      });
      await writeFile(path.join(evidenceDir, evidence + "-navigation-geometry.json"), JSON.stringify(navigation, null, 2));
      await captureSettledRoute(page, evidenceDir, evidence + "-navigation");
      assert.equal(navigation.position, scale === 200 ? "static" : "fixed", "onboarding action position follows reading measure");
      if (scale === 100) assert.ok(Math.abs(navigation.bottom - navigation.viewportHeight) <= 1, "normal-size action bar stays at viewport bottom");
      assert.ok(navigation.buttons.length === 2 && navigation.buttons.every(button => button.label && button.width >= 44 && button.height >= 44 && button.contained && button.visible && button.font >= metrics.root * .875 - .5 && button.words.length && button.words.every(word => word.lines === 1 && word.contained)), "onboarding step actions remain readable and reachable: " + JSON.stringify(navigation));
    }
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await waitForRootFontLayout(page, 16);
  };
  try {
    assert.equal((await page.goto(baseUrl + "/onboarding?edit=true&returnTo=%2Fprofile", { waitUntil: "networkidle", timeout: 30000 }))?.status(), 200);
    await step(1);
    await main.locator("#age").waitFor();
    assert.equal(await main.getByRole("heading", { level: 1, name: "Editing fitness profile" }).count(), 1);
    await main.locator("#age").fill("15");
    await main.getByRole("button", { name: "Next", exact: true }).click();
    await main.locator('#age[aria-invalid="true"]').waitFor();
    await step(1);
    await main.locator("#age").fill("23");
    await main.locator("#height_cm").fill("180");
    await main.locator("#weight_kg").fill("75");
    await inspectFields("basic", "#age, #height_cm, #weight_kg", { top: true });
    assert.equal(await main.locator("#age").inputValue(), "23");
    await next(2);
    await choose("checkbox", "Improve health");
    await choose("radio", "Improve health");
    await next(3);
    await choose("radio", "General fitness / no specific sport");
    await choose("radio", "New");
    await choose("radio", "Home");
    await choose("radio", "Moderate");
    await main.locator("#training_days_per_week").fill("1");
    await main.locator("#workout_duration_minutes").fill("30");
    await choose("radio", "Morning");
    await choose("checkbox", "Monday");
    await next(4);
    await choose("radio", "Balanced");
    await main.locator("#meals-per-day").fill("3");
    await main.getByRole("button", { name: "No preference", exact: true }).click();
    await main.locator("#weekly-budget").fill("250");
    await main.locator("#budget-currency").selectOption("EUR");
    await inspectFields("budget", "#weekly-budget, #budget-currency");
    assert.equal(await main.locator("#weekly-budget").inputValue(), "250");
    assert.equal(await main.locator("#budget-currency").inputValue(), "EUR");
    await next(5);
    await main.locator("#movements-avoid").fill("QA synthetic note");
    await inspectFields("constraints", "#movements-avoid, #mobility-limits, #professional-restrictions");
    assert.equal(await main.locator("#movements-avoid").inputValue(), "QA synthetic note");
    await main.getByRole("button", { name: "Cancel", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
    await page.waitForURL(url => url.pathname === "/profile");
    assert.equal(writes, 0, "onboarding edit-mode QA never writes or completes a profile");
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
  }
}

// Both entry points must render the same authoritative food preference form.
async function checkIosCoachingAndFoodPreferences(page, scene, baseUrl, evidenceDir) {
  const longTag = "QA-" + "LongUnbrokenCuisine".repeat(5);
  const stored = { weekly_food_budget: 80, budget_currency: "EUR", max_cooking_time_minutes: 30, meal_prep_days: [], cooking_skill: null, kitchen_equipment: [], preferred_cuisines: [longTag], disliked_foods: [], allergies: "QA stored allergy", repeat_tolerance: null, meals_per_day: 3, ingredient_reuse_preference: null, grocery_style_preference: null };
  let available = false;
  let writes = 0;
  const pattern = url => url.hostname.endsWith(".supabase.co") && url.pathname.endsWith("/user_nutrition_preference_profiles");
  const handler = async route => {
    if (route.request().method() !== "GET") { writes++; return route.abort(); }
    await route.fulfill({ status: available ? 200 : 503, contentType: "application/json", body: JSON.stringify(available ? [stored] : { message: "QA preference request unavailable" }) });
  };
  await page.route(pattern, handler);
  try {
    for (const [route, name] of [["/settings/coaching-profile", "coaching-profile"], ["/my-meal-plan/food-preferences?date=2026-12-01", "food-preferences"]]) {
      available = false;
      assert.equal((await page.goto(baseUrl + route, { waitUntil: "networkidle", timeout: 30000 }))?.status(), 200);
      const form = page.locator("[data-ios-food-preferences-form]");
      await form.getByRole("alert").waitFor();
      assert.equal(await form.locator("input").count(), 0, "failed read cannot expose an editable default profile");
      await form.scrollIntoViewIfNeeded();
      await captureSettledRoute(page, evidenceDir, scene.id + "-" + name + "-unavailable", { top: false });
      available = true;
      await form.getByRole("button", { name: "Retry", exact: true }).click();
      const allergy = form.getByLabel("Allergies", { exact: true });
      await allergy.waitFor();
      assert.equal(await allergy.inputValue(), "QA stored allergy");
      const save = form.getByRole("button", { name: "Save changes", exact: true });
      assert.equal(await save.isDisabled(), true);
      await allergy.fill("QA unsaved draft");
      const budget = form.getByLabel("Weekly budget", { exact: true });
      await budget.fill("-1");
      assert.equal(await budget.getAttribute("aria-invalid"), "true");
      assert.equal(await save.isDisabled(), true);
      await budget.fill("80");
      assert.equal(await save.isDisabled(), false);
      const fitness = page.locator("[data-ios-coaching-fitness]");
      if (name === "coaching-profile") {
        await fitness.getByLabel("Movements or activities to avoid", { exact: true }).waitFor();
        assert.equal(await fitness.getByRole("button", { name: "Save fitness constraints", exact: true }).isDisabled(), true);
      }
      for (const scale of [100, 200]) {
        await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
        await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
        for (const section of [form, ...(name === "coaching-profile" ? [fitness] : [])]) {
          const metrics = await section.evaluate(element => {
            const box = element.getBoundingClientRect();
            const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
            const controls = [...element.querySelectorAll("input, textarea, button")].map(node => {
              const r = node.getBoundingClientRect();
              return { field: node.matches("input,textarea"), name: node.getAttribute("aria-label") || [...(node.labels ?? [])].map(label => label.textContent.trim()).filter(Boolean).join(" ") || node.textContent.trim(), width: r.width, height: r.height, size: parseFloat(getComputedStyle(node).fontSize), contained: r.left >= box.left - 1 && r.right <= box.right + 1 };
            });
            return { root, controls, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
          });
          const suffix = section === fitness ? "fitness" : "food";
          await writeFile(path.join(evidenceDir, scene.id + "-" + name + "-" + suffix + "-" + scale + "-geometry.json"), JSON.stringify(metrics, null, 2));
          const invalid = metrics.controls.filter(control => !control.name || control.width < 44 || control.height < 44 || !control.contained || (control.field && control.size < metrics.root - .5));
          assert.ok(metrics.controls.length && !invalid.length && !metrics.overflow, "context controls and text: " + JSON.stringify({ root: metrics.root, overflow: metrics.overflow, invalid }));
        }
        assert.equal(await allergy.inputValue(), "QA unsaved draft");
        await form.locator("[data-ios-tag-chip]").first().scrollIntoViewIfNeeded();
        await captureSettledRoute(page, evidenceDir, scene.id + "-" + name + "-" + scale, { top: false });
      }
      await allergy.fill("QA stored allergy");
      assert.equal(await save.isDisabled(), true);
      await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
      await waitForRootFontLayout(page, 16);
    }
    assert.equal(writes, 0, "read-only QA never updates the preference profile");
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
  }
}

// Exercise actual progress editing and named photo controls without a write.
// Use synthetic read-only status/activity; never save permissions or revoke a real connection.
async function checkIosConnections(page, scene, baseUrl, evidenceDir) {
  let valid = false;
  let writes = 0;
  const connection = { id: "qa-connection", scopes: [], is_active: true, created_at: "2026-01-01T10:00:00Z", last_used_at: null, revoked_at: null };
  const activity = { id: "qa-activity", timestamp: connection.created_at, action: "QA-" + "LongUnbrokenActivity".repeat(5), category: "read", status: "allowed", summary: "Fixture-only activity", connectionLabel: "ChatGPT" };
  const pattern = url => ["/api/mcp/connections", "/api/mcp/activity"].includes(url.pathname);
  const handler = async route => {
    if (route.request().method() !== "GET") { writes++; return route.abort(); }
    const body = !valid ? {} : new URL(route.request().url()).pathname.endsWith("/connections") ? { connections: [connection] } : { activities: [activity] };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  };
  await page.route(pattern, handler);
  const cards = "[data-ios-connection-hero], [data-ios-connection-status], [data-ios-connection-activity], [data-ios-connection-setup], [data-ios-connection-manual], [data-ios-connection-permissions]";
  const geometry = async (name, scale) => {
    await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
    await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
    for (const card of await page.locator(cards).all()) {
      const metrics = await card.evaluate(element => {
        const box = element.getBoundingClientRect();
        const controls = [...element.querySelectorAll("button, a")].map(node => {
          const r = node.getBoundingClientRect();
          return { width: r.width, height: r.height, contained: r.left >= box.left - 1 && r.right <= box.right + 1, name: node.getAttribute("aria-label") || node.textContent.trim() };
        }).filter(control => control.width && control.height);
        return { controls, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.ok(metrics.controls.every(control => control.name && control.width >= 44 && control.height >= 44 && control.contained) && !metrics.overflow, "connection controls and reflow: " + JSON.stringify(metrics));
    }
    await captureSettledRoute(page, evidenceDir, scene.id + "-" + name + "-" + scale, { top: true });
  };
  try {
    await page.goto(baseUrl + "/settings/connections", { waitUntil: "networkidle", timeout: 30000 });
    const hero = page.locator("[data-ios-connection-hero]");
    const status = page.locator("[data-ios-connection-status]");
    const history = page.locator("[data-ios-connection-activity]");
    await status.getByRole("alert").waitFor(); await history.getByRole("alert").waitFor();
    await hero.getByText("Connection unknown", { exact: true }).waitFor();
    assert.equal(await status.getByRole("button", { name: "Revoke connection" }).isDisabled(), true);
    assert.equal(await status.getByText("Not connected", { exact: true }).count(), 0);
    assert.equal(await history.getByText("No ChatGPT activity has been recorded yet.").count(), 0);
    await captureSettledRoute(page, evidenceDir, scene.id + "-connections-unverified", { top: true });
    valid = true;
    for (const card of [hero, status, history]) await card.getByRole("button", { name: "Refresh", exact: true }).click();
    await status.locator("[data-ios-connection-dates]").waitFor(); await history.locator("[data-ios-connection-activity-row]").waitFor();
    assert.equal(await status.getByRole("button", { name: "Revoke connection" }).isDisabled(), false);
    const permissions = page.locator("[data-ios-connection-permissions]");
    await permissions.getByRole("button", { name: "Choose specific areas", exact: false }).waitFor();
    const switches = permissions.locator("[data-ios-permission-actions] button");
    if (await switches.count()) {
      assert.equal(await switches.count(), 16);
      const names = await switches.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label")));
      assert.equal(new Set(names).size, 16, "scope controls identify their area and action");
    }
    for (const scale of [100, 200]) await geometry("connections", scale);
    valid = false;
    await status.getByRole("button", { name: "Refresh", exact: true }).click(); await history.getByRole("button", { name: "Refresh", exact: true }).click();
    await status.getByRole("alert").waitFor(); await history.getByRole("alert").waitFor();
    assert.equal(await status.locator("[data-ios-connection-dates]").count(), 0);
    assert.equal(await history.locator("[data-ios-connection-activity-row]").count(), 0);
    valid = true;
    for (const [alias, target, name] of [["/settings/ai-imports", "/settings/connections", "connection-alias"], ["/settings/ai-imports/chatgpt-setup", "/settings/connections/chatgpt", "connection-setup-alias"]]) {
      await page.goto(baseUrl + alias, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForURL(url => url.pathname === target);
      await captureSettledRoute(page, evidenceDir, scene.id + "-" + name, { top: true });
      await writeFile(path.join(evidenceDir, scene.id + "-" + name + "-redirect.json"), JSON.stringify({ requestedRoute: alias, resolvedRoute: target }, null, 2));
    }
    await page.goto(baseUrl + "/settings/connections/chatgpt", { waitUntil: "networkidle", timeout: 30000 });
    const setup = page.locator("[data-ios-connection-setup], [data-ios-connection-manual]"); await setup.waitFor();
    if (await setup.locator("button").filter({ hasText: "Open ChatGPT" }).count()) assert.equal(await setup.getByRole("button", { name: "Open ChatGPT", exact: true }).isDisabled(), true);
    for (const scale of [100, 200]) await geometry("connection-setup", scale);
    assert.equal(writes, 0, "connection route QA is read-only");
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size")); await page.unroute(pattern, handler);
  }
}

async function checkIosProgressForms(page, scene, baseUrl, evidenceDir) {
  const date = "2026-12-01";
  const records = {
    progress_entries: [{ id: "00000000-0000-4000-8000-000000000044", user_id: "00000000-0000-4000-8000-000000000001", entry_date: date, body_weight_kg: 75.5, waist_cm: 80, notes: "QA note before edit", created_at: `${date}T08:00:00Z`, updated_at: `${date}T08:00:00Z` }],
    body_measurements: [],
    progress_photos: []
  };
  const pattern = url => url.hostname.endsWith(".supabase.co") && Object.hasOwn(records, url.pathname.split("/").at(-1));
  const handler = async route => {
    assert.equal(route.request().method(), "GET", "read-only progress QA must not mutate private data");
    const key = new URL(route.request().url()).pathname.split("/").at(-1);
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "x-plaivra-qa-fixture": "progress-read-only" }, body: JSON.stringify(records[key]) });
  };
  await page.route(pattern, handler);
  try {
    const response = await page.goto(baseUrl + "/progress", { waitUntil: "networkidle", timeout: 30000 });
    assert.equal(response?.status(), 200);
    const link = page.locator("[data-ios-progress-records]");
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "/personal-records");
    assert.ok((await link.boundingBox())?.height >= 56, "records navigation target");
    await page.getByRole("button", { name: `Edit progress entry from ${date}` }).click();
    const editor = page.locator("[data-ios-progress-edit]");
    await editor.waitFor();
    assert.equal(await page.getByRole("tab", { name: "History", exact: true }).getAttribute("aria-selected"), "true");
    const note = editor.getByRole("textbox", { name: "Notes", exact: true });
    assert.equal(await note.inputValue(), "QA note before edit");
    await note.fill("QA unsaved text, not a number");
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await editor.locator("input").evaluateAll(nodes => nodes.map(node => ({ name: [...(node.labels || [])].map(label => label.textContent.trim()).join(" "), type: node.type, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, size: parseFloat(getComputedStyle(node).fontSize), rootSize: parseFloat(getComputedStyle(document.documentElement).fontSize) })));
      assert.equal(metrics.length, 15, "all edit fields remain available");
      assert.ok(metrics.every(field => field.name && field.width >= 44 && field.height >= 44 && field.size >= field.rootSize - .5), "progress edit labels and geometry: " + JSON.stringify(metrics));
      assert.equal(await note.inputValue(), "QA unsaved text, not a number");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "progress editor horizontal overflow");
      await captureSettledRoute(page, evidenceDir, scene.id + "-progress-edit-" + scale, { top: true });
    }
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await editor.waitFor({ state: "detached" });
    await page.getByRole("tab", { name: "Photos", exact: true }).click();
    const photos = page.locator("[data-ios-progress-photos]");
    await photos.waitFor();
    for (const label of ["Photo file", "Type", "Date", "Before", "After"]) assert.equal(await photos.getByLabel(label, { exact: true }).count(), 1, "named private photo field: " + label);
    assert.equal(await photos.locator("[data-ios-progress-comparison]").count(), 0, "no invented photo comparison");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "progress photos horizontal overflow");
    await captureSettledRoute(page, evidenceDir, scene.id + "-progress-photos-200", { top: true });
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
  }
}

// Read-only record fixtures exercise both routes without altering record authority.
async function checkIosPersonalRecords(page, scene, baseUrl, evidenceDir) {
  const subject = { identityKind: "verified_activity", identity: "strength:qa-record", name: "Standing unilateral overhead shoulder press", sportDomain: "strength", sportName: "Strength" };
  const definition = { id: "highest-load-v1", key: "highest_load", version: "1", label: "Highest load", comparisonDirection: "higher_better", canonicalUnit: "kg" };
  const currentBest = { eventId: "qa-current", lineageId: "qa-lineage", subject, definition, value: 42.5, context: [], achievedAt: "2026-12-01T12:00:00Z", rawAchievedAt: "2026-12-01T12:00:00Z", source: "verified", sourceWorkoutId: "qa-workout", notes: null, editable: false, eventSemanticsVersion: "verified-set-event-v2", editAuthority: null };
  const previousBest = { ...currentBest, eventId: "qa-previous", value: 40, source: "manual", sourceWorkoutId: null, editable: true, notes: "QA record note", eventSemanticsVersion: "manual-event-time-v1", editAuthority: { catalogRevisionId: null, authoritySnapshot: {} } };
  const lineage = { lineageId: currentBest.lineageId, subject, definition, currentBest, previousBest };
  const list = { latestAchievement: currentBest, representedSports: [{ domain: "strength", name: "Strength" }], groups: [{ sportDomain: "strength", sportName: "Strength", records: [lineage] }], nextCursor: null, notices: [] };
  const detail = { lineage, history: [currentBest, previousBest], selectedEventId: currentBest.eventId, nextCursor: null };
  const pattern = url => ["/api/personal-records", "/api/personal-records/qa-lineage"].includes(url.pathname);
  const handler = async route => {
    assert.equal(route.request().method(), "GET", "read-only record QA must not mutate record history");
    const body = new URL(route.request().url()).pathname.endsWith("qa-lineage") ? detail : list;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  };
  await page.route(pattern, handler);
  try {
    assert.equal((await page.goto(baseUrl + "/personal-records", { waitUntil: "networkidle", timeout: 30000 }))?.status(), 200);
    const row = page.locator("[data-ios-record-row]");
    await row.waitFor();
    assert.equal(await page.locator("main").count(), 1, "records use the App Shell main landmark");
    assert.equal(await row.getAttribute("href"), "/personal-records/qa-lineage");
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await row.evaluate(element => {
        const box = element.getBoundingClientRect();
        const arrow = element.querySelector("[data-ios-record-chevron]").getBoundingClientRect();
        return { height: box.height, arrowOffset: Math.abs(arrow.top + arrow.height / 2 - box.top - box.height / 2), overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.ok(metrics.height >= 56 && metrics.arrowOffset < 2 && !metrics.overflow, "record row geometry: " + JSON.stringify(metrics));
      await captureSettledRoute(page, evidenceDir, scene.id + "-records-" + scale, { top: true });
    }
    await row.click();
    const best = page.locator("[data-ios-record-current-best]");
    await best.waitFor();
    assert.equal(await page.locator("main").count(), 1, "record detail uses the App Shell main landmark");
    assert.equal(await best.locator('a[href="/workout-history/qa-workout"]').count(), 1, "record source is preserved");
    const history = page.locator("[data-ios-record-history]");
    assert.equal(await history.locator("article").count(), 2);
    assert.equal(await history.locator("[data-ios-record-actions] button").count(), 2, "only the manual event has edit/delete actions");
    for (const scale of [100, 200]) {
      await page.evaluate(scale => document.documentElement.style.setProperty("font-size", scale + "%", "important"), scale);
      await waitForRootFontLayout(page, scale === 200 ? 32 : 16);
      const metrics = await history.locator("[data-ios-record-actions] button").evaluateAll(nodes => nodes.map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, label: node.getAttribute("aria-label") })));
      assert.ok(metrics.every(item => item.width >= 44 && item.height >= 44 && item.label), "manual record action geometry: " + JSON.stringify(metrics));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "record detail horizontal overflow");
      await captureSettledRoute(page, evidenceDir, scene.id + "-record-detail-" + scale, { top: true });
    }
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.unroute(pattern, handler);
  }
}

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
      await assertShellHeader(page, scene);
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
        await assertHeroIntroContrast(page, "[data-ios-today-workout]", "[data-ios-workout-intro]");
        await assertCompactTrainingHero(page, "[data-ios-today-workout]", "[data-ios-today-preview-disclosure]", "[data-ios-workout-action]");
        assert.ok((await hero.locator("[data-ios-workout-name]").innerText()).trim().length > 0);
        const start = hero.locator("[data-ios-workout-action]");
        assert.ok((await start.getAttribute("href"))?.startsWith("/workouts/session/day/"));
        const box = await start.boundingBox();
        assert.ok(box && box.height >= 52, "Today primary action below 52px");
        const preview = hero.locator("[data-ios-workout-preview]");
        const disclosure = hero.locator("[data-ios-today-preview-disclosure] button").first();
        await assertDomOrder(page, "[data-ios-workout-action]", "[data-ios-workout-preview]", true, "Today action precedes exercise details");
        assert.ok(await preview.locator("p").count() > 0, "Today exercise preview rows retained");
        assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
        assert.ok(!(await preview.isVisible()), "Today exercise details initially collapsed");
        if (scene.actions) {
          const rows = await preview.locator("p").allTextContents();
          await disclosure.click();
          assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
          assert.ok(await preview.isVisible(), "Today exercise details can be expanded");
          assert.deepEqual(await preview.locator("p").allTextContents(), rows);
          await disclosure.click();
          assert.ok(!(await preview.isVisible()), "Today exercise details can be collapsed");
        }

      }
      await captureSettledRoute(page, evidenceDir, `${scene.id}-dashboard`, { top: true });
      if (scene.ios) await assertScaledHeader(page, evidenceDir, `${scene.id}-dashboard`);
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
          if (destination === "/my-workout/plans") await page.locator("[data-train-today-card]").waitFor();
          if (destination === "/progress") await page.locator("[data-ios-progress-tabs]").waitFor();
          if (destination === "/calories") await page.locator("#actual-heading").waitFor();
          if (destination === "/dashboard") await page.locator('[aria-labelledby="today-progress"][data-nutrition-loaded="true"]').waitFor();
          if (destination === "/my-workout/plans") await assertDomOrder(page, "[data-train-today-card]", "[data-ios-train-secondary-actions]", true, "training execution before creation");
          if (destination === "/progress") {
            const tabs = await page.locator("[data-ios-progress-tabs] [role=tab]").evaluateAll(elements => elements.map(element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const lines = new Set([...range.getClientRects()].filter(r => r.width && r.height).map(r => Math.round(r.top)));
              return { lines: lines.size, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height };
            }));
            assert.ok(tabs.every(tab => tab.lines === 1 && tab.width >= 44 && tab.height >= 44), "progress tab words and hit targets");
          }
          await captureSettledRoute(page, evidenceDir, `${scene.id}-nav-${destination.split("/").filter(Boolean).join("-")}`, { top: true });
        }
      }
      // Keep navigation fixtures intact; only the additional nutrition domain checks need this API contract.
      await installNutritionV1ApiFixtures(context, { name: "ios-shell-domain-hierarchy", language: "en", route: "/calories/food-hub" });
      await checkDomainHierarchy(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosWellnessRoutes(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosSettingsChildren(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosSubscriptionAccess(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosProfileEditor(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosCoachingAndFoodPreferences(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosConnections(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosProgressForms(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosPersonalRecords(page, scene, baseUrl, evidenceDir);
      await checkPlanEditorScope(page, scene, baseUrl, evidenceDir);
      if (scene.ios) await checkIosOnboarding(page, scene, baseUrl, evidenceDir);
      const welcome = await page.goto(`${baseUrl}/welcome`, { waitUntil: "networkidle", timeout: 30_000 });
      assert.equal(welcome?.status(), 200);
      const welcomeLayout = page.locator(`[data-ios-welcome-layout="${scene.ios ? "ios" : "legacy"}"]`);
      await welcomeLayout.waitFor();
      const continueSetup = welcomeLayout.getByRole("button", { name: "Continue setup", exact: true });
      await continueSetup.waitFor();
      await page.waitForFunction(() => {
        const button = document.querySelector("[data-ios-welcome-intro] button");
        return button && !button.disabled && document.fonts.status === "loaded";
      });
      const introFirst = await welcomeLayout.evaluate(element => {
        const intro = element.querySelector("[data-ios-welcome-intro]");
        const example = element.querySelector("[data-ios-welcome-example]");
        return Boolean(intro && example && (intro.compareDocumentPosition(example) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      assert.equal(introFirst, scene.ios, "Welcome reading order must match the platform");
      if (scene.ios) {
        const box = await continueSetup.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 52 && box.y >= 0 && box.y + box.height <= scene.viewport.height,
          "Welcome primary action must be fully visible without scrolling");
      }
      await captureSettledRoute(page, evidenceDir, `${scene.id}-welcome`, { top: true });
      // The public entry must keep both real account destinations reachable
      // before extended explanation on compact iOS; legacy DOM order stays intact.
      const landing = await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 30_000 });
      assert.equal(landing?.status(), 200);
      assert.equal(new URL(page.url()).pathname, "/");
      const hero = page.locator("main > section").first();
      await hero.locator("h1").waitFor();
      await page.waitForFunction(() => document.fonts.status === "loaded");
      const registration = hero.locator('a[href="/register"]');
      const signIn = hero.locator('a[href="/login"]');
      const explanation = hero.getByText("Connect Plaivra -> choose limited permissions -> ask ChatGPT -> track the tool-confirmed result.", { exact: true });
      const confirmation = hero.getByText("Manual execution and correction controls stay available. Consequential or destructive actions still require explicit confirmation.", { exact: true });
      assert.equal(await registration.count(), 1);
      assert.equal(await signIn.count(), 1);
      assert.ok(await explanation.isVisible() && await confirmation.isVisible(), "public permission and confirmation copy must remain available");
      // The presentation hook switches DOM order after hydration; measure only
      // the settled platform layout, and fail if it never arrives.
      await page.waitForFunction(expected => {
        const element = document.querySelector("main > section");
        const action = element?.querySelector('a[href="/login"]');
        const details = [...(element?.querySelectorAll("p") || [])].find(p => p.textContent.startsWith("Connect Plaivra ->"));
        return Boolean(action && details) && Boolean(action.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING) === expected;
      }, scene.ios, { timeout: 10000 });
      const actionsFirst = await hero.evaluate(element => {
        const action = element.querySelector('a[href="/login"]');
        const details = [...element.querySelectorAll("p")].find(p => p.textContent.startsWith("Connect Plaivra ->"));
        return Boolean(action && details && (action.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      assert.equal(actionsFirst, scene.ios, "Landing reading order must match the platform");
      const landingBoxes = [await registration.boundingBox(), await signIn.boundingBox()];
      if (scene.ios) {
        assert.ok(landingBoxes.every(box => box && box.width >= 44 && box.height >= 52 && box.y >= 0 && box.y + box.height <= scene.viewport.height),
          "Landing account entry actions must be fully visible without scrolling");
      }
      if (scene.ios) {
        const header = page.locator("header").first();
        assert.equal(await header.getByRole("link", { name: "Create account", exact: true }).count(), 1);
        for (const scale of [100, 200]) {
          await page.evaluate(scale => { document.documentElement.style.fontSize = scale + "%"; }, scale);
          const controls = await header.evaluate(element => {
            const lines = node => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return new Set([...range.getClientRects()].filter(rect => rect.width > 1 && rect.height > 1).map(rect => Math.round(rect.top))).size;
            };
            return [...element.querySelectorAll("a,button")].filter(node => node.getBoundingClientRect().width > 0).map(node => {
              const rect = node.getBoundingClientRect();
              const label = node.querySelector("[data-ios-public-register-label]") || node;
              const icon = node.querySelector("[data-ios-public-register-icon]");
              return { width: rect.width, height: rect.height, left: rect.left, right: rect.right,
                lines: lines(label), iconVisible: Boolean(icon && icon.getBoundingClientRect().width > 0),
                language: Boolean(node.closest('[role="group"]')), register: node.getAttribute("href") === "/register" };
            });
          });
          assert.ok(controls.every(control => control.width >= 44 && control.height >= 44 && control.left >= 0 && control.right <= scene.viewport.width + 1), "public header hit targets must fit");
          if (scale === 100) {
            assert.ok(controls.filter(control => control.language || control.register).every(control => control.lines === 1 || control.iconVisible), "public header labels must not break into fragments");
          }
        }
        await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
      }
      await page.screenshot({ path: path.join(evidenceDir, `${scene.id}-landing.png`) });
      await writeFile(path.join(evidenceDir, `${scene.id}-landing.json`), JSON.stringify({
        route: "/", viewport: [scene.viewport.width, scene.viewport.height], actionsFirst, landingBoxes,
        head: process.env.QA_HEAD_SHA || process.env.GITHUB_SHA || null
      }, null, 2));
      if (scene.ios) await checkIosReadingAndAuthorization(page, baseUrl, evidenceDir, scene.id);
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
