import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";

const icon = new URL("../app/icon.png", import.meta.url);
const apple = new URL("../app/apple-icon.png", import.meta.url);
const original = new URL("../public/plaivra-logo.png", import.meta.url);

test("tab and home-screen icons use right-sized branded assets rather than full-size logo", async () => {
  for (const [file, size, maximumBytes] of [[icon, 64, 32 * 1024], [apple, 180, 96 * 1024]]) {
    const data = await sharp(readFileSync(file)).metadata();
    assert.equal(data.width, size);
    assert.equal(data.height, size);
    assert.equal(data.format, "png");
    assert.ok(statSync(file).size <= maximumBytes, "icon byte budget");
  }
  const master = await sharp(readFileSync(original)).metadata();
  assert.ok(master.width >= 512 && master.height >= 512, "retain full logo for print and other surfaces");
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(layout, /url:\s*"\/plaivra-logo\.png"/);
});
