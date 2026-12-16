const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");
process.env.PORT ||= "0";

async function test() {
  const { browser, server, page } = await boot({ w: 390, h: 844, touch: true, profile: "eyes-" + Date.now(), dpr: 1 });
  try {
    page.setDefaultTimeout(5000);
    await page.evaluate(() => {
      const { ops } = TypeRPhotoshop;
      ops.newDocument({ name: "test.psd", width: 240, height: 320, resolution: 72, background: "#ffffff" });
      ops.newText(120, 160, "Hello!");
      TypeRApp.setTool("move");
      TypeRTouch.openSheet("layers");
    });
    const row = page.locator(".layer").filter({ has: page.locator(".layer__thumb--text") });
    const eye = row.locator(".layer__eye");
    await eye.tap();
    await row.locator('[aria-pressed="false"].layer__eye').waitFor();
    await row.locator(".layer__name").tap();
    await row.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)));
    assert.equal(await row.getAttribute("aria-selected"), "true");
    assert.ok(await eye.locator("svg").evaluate(el => Number(getComputedStyle(el).opacity) > 0), "the hidden layer needs a visible control without hovering");
    await eye.tap();
    await row.locator('[aria-pressed="true"].layer__eye').waitFor();
    console.log("Touch layer visibility, selection and restore passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
