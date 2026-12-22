// Run against a local server with Playwright and Chromium installed.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

async function test() {
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.route("**/api/music**", (route) =>
      route.fulfill({ json: { tracks: [], errors: ["离线"] } }),
    );
    await page.goto("http://127.0.0.1:8765/");
    const click = (selector) => page.click(selector);
    const wait = (selector) => page.waitForSelector(selector);
    await click("#play");
    await page.waitForFunction(() => audio.currentTime > 0.1);
    await click("#next");
    await page.waitForFunction(
      () => current.id === "demo1" && audio.currentTime > 0.1,
    );
    await click("#now .fav");
    await click('[data-page="likes"]');
    assert.equal(await page.locator("[data-n]").count(), 1);
    await click("#cut");
    await wait("#tools");
    await page.fill("#from", "6");
    await page.fill("#to", "3");
    assert(await page.isDisabled("#export"));
    await page.fill("#from", "1.5");
    await page.fill("#to", "5");
    await click("#preview");
    const download = page.waitForEvent("download");
    await click("#export");
    const path = await (await download).path();
    const bytes = await fs.readFile(path);
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal((bytes.length - 44) / bytes.readUInt32LE(28), 3.5);
    assert(bytes.subarray(44).some((x) => x !== 0));
    await click("#keep");
    await wait('[data-page="edits"].active');
    await page.setInputFiles("#files", {
      name: "clip.wav",
      mimeType: "audio/wav",
      buffer: bytes,
    });
    await wait('[data-page="library"].active');
    await click("#mic");
    await click("#begin");
    await wait("#stop");
    await page.waitForTimeout(1100);
    await click("#begin");
    await click("#begin");
    await page.waitForTimeout(500);
    await click("#stop");
    await wait('[data-page="recordings"].active');
    await click('[data-n="0"]');
    await page.waitForFunction(
      () => audio.currentTime > 0.1 && current.kind === "rec",
    );
    await page.reload();
    await page.waitForFunction(() => local.length === 3);
    assert.deepEqual(
      await page.evaluate(() => local.map((t) => t.kind).sort()),
      ["edit", "file", "rec"],
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await click("#menu");
    await click('[data-page="edits"]');
    await click('[data-n="0"]');
    await page.waitForFunction(
      () => current.kind === "edit" && audio.currentTime > 0.1,
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "Offline playback, favorites, WAV trim, import, mock recording, persistence and mobile layout passed.",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
