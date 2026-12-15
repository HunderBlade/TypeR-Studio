const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");

async function test() {
  const { browser, server, page } = await boot({ profile: "patterns", dpr: 1 });
  try {
    page.setDefaultTimeout(4500);
    await page.evaluate(() => {
      const { ops } = TypeRPhotoshop;
      ops.newDocument({ name: "test.psd", width: 480, height: 320, resolution: 72, background: "#ffffff" });
      ops.newText(240, 160, "TEST");
    });
    const open = async () => {
      await page.locator(".menu__button").filter({ hasText: /^Layer$/ }).click();
      await page.getByText("Layer Style", { exact: true }).filter({ visible: true }).first().hover();
      await page.getByText("Pattern Overlay…", { exact: true }).filter({ visible: true }).first().click();
    };
    await open();
    const dlg = page.locator(".fxdlg");
    await dlg.locator(".fxdlg__tile").nth(1).click();
    const set = async (label, value) => dlg.locator('input[type=number][aria-label="' + label + '"]').fill(String(value));
    await set("Scale", 175);
    await set("Angle", 37);
    await set("Opacity", 62);
    await set("Offset X", -14);
    await dlg.getByText("Link with Layer", { exact: true }).click();
    await dlg.getByText("OK", { exact: true }).click();
    const roundTrip = () => page.evaluate(async () => {
      const { app } = TypeRPhotoshop;
      const bytes = await TypeRPSD.write(app.doc);
      const lib = await TypeRPSD.library();
      const psd = lib.readPsd(bytes, { useImageData: true });
      const node = psd.children.find(layer => layer.text);
      const tile = psd.patterns?.[0];
      return { effect: TypeRPSD.effectsFromPsd(node.effects)?.patternOverlay, count: psd.patterns?.length, bounds: tile?.bounds, id: tile?.id, data: tile && Array.from(tile.data.slice(0, 8)) };
    });
    const result = await roundTrip();
    assert.deepEqual(result.data, [0, 0, 0, 255, 255, 255, 255, 255]);
    assert.equal(result.count, 1);
    assert.equal(result.effect.pattern.id, result.id);
    assert.equal(result.effect.scale, 175);
    assert.equal(result.effect.angle, 37);
    assert.equal(result.effect.opacity, 62);
    assert.equal(result.effect.phase.x, -14);
    assert.equal(result.effect.align, false);
    await open();
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 7;
      canvas.height = 3;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 1, 3);
      return canvas.toDataURL().split(",")[1];
    });
    await dlg.locator("input[type=file]").setInputFiles({ name: "test.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await dlg.locator(".fxdlg__tile").nth(4).waitFor();
    await dlg.getByText("Snap to Origin").click();
    await dlg.getByText("OK", { exact: true }).click();
    const custom = await roundTrip();
    assert.deepEqual(custom.bounds, { x: 0, y: 0, w: 7, h: 3 });
    assert.deepEqual(custom.data, [255, 0, 0, 255, 0, 0, 0, 0]);
    assert.deepEqual(custom.effect.phase, { x: 0, y: 0 });
    await page.evaluate(async () => {
      const { app, ops } = TypeRPhotoshop;
      const bytes = await TypeRPSD.write(app.doc);
      await ops.openBlob(new File([bytes], "reopened.psd"), "reopened.psd");
      ops.selectLayer(app.doc.state.layers.find(layer => layer.kind === "text").id);
    });
    await page.keyboard.press("Alt+Shift+KeyP");
    await dlg.waitFor();
    const [x, y, zoom] = await page.evaluate(() => {
      const stage = document.querySelector("#stage").getBoundingClientRect();
      const dialog = document.querySelector(".fxdlg").getBoundingClientRect();
      const x = dialog.left - stage.left > stage.right - dialog.right ? stage.left + 5 : stage.right - 45;
      return [x, stage.top + 10, TypeRPhotoshop.app.doc.view.zoom];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 32, y + 16, { steps: 4 });
    await page.mouse.up();
    assert.equal(Number(await dlg.locator('input[type=number][aria-label="Offset X"]').inputValue()), Math.round(32 / zoom));
    await set("Scale", 42);
    await dlg.getByText("Cancel", { exact: true }).click();
    assert.deepEqual(await roundTrip(), custom);
    await open();
    await set("Scale", 83);
    await dlg.getByText("OK", { exact: true }).click();
    const edited = await roundTrip();
    assert.deepEqual(edited, { ...custom, effect: { ...custom.effect, scale: 83 } });
    // A positive angle in Photoshop tilts a vertical red stripe down to the right.
    // Use a non-square tile with transparency so reversing the rotation is visible.
    const colors = await page.evaluate(() => {
      const { app, ops, fxDefault, embedPattern, paintDoc } = TypeRPhotoshop;
      ops.newDocument({ name: "rotation.psd", width: 320, height: 180, resolution: 72, background: "#ffffff" });
      const data = new Uint8ClampedArray(36 * 18 * 4);
      for (let y = 0; y < 18; y++) for (let x = 0; x < 12; x++) data.set([255, 0, 0, 255], (36 * y + x) * 4);
      const pattern = embedPattern({ id: crypto.randomUUID(), name: "Stripe" }, { w: 36, h: 18, data });
      const fx = { ...fxDefault("patternOverlay"), pattern, angle: 25, scale: 150, align: false, phase: { x: 12, y: -7 } };
      ops.setLayerEffects([app.doc.state.layers[0].id], () => ({ patternOverlay: fx }));
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d");
      paintDoc(app.doc, ctx, { keep: true });
      const at = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
      // Opposite sides of a repeat boundary measured in Photoshop 2026.
      const samples = [[30, 10], [50, 53], [30, 53], [209, 160], [210, 162]].map(([x, y]) => at(x, y));
      for (const scale of [200, 50]) {
        ops.setLayerEffects([app.doc.state.layers[0].id], () => ({
          patternOverlay: { ...fx, angle: 0, scale, phase: { x: 0, y: 0 } },
        }));
        paintDoc(app.doc, ctx, { keep: true });
        samples.push(at(scale === 200 ? 23 : 6, 0));
      }
      return samples;
    });
    const red = [255, 0, 0, 255], white = [255, 255, 255, 255];
    assert.deepEqual(colors.slice(0, 5), [red, red, white, white, red]);
    for (const [r, g, b, a] of colors.slice(5)) {
      assert.equal(r, 255);
      assert.ok(g > 0 && g < 255 && g === b);
      assert.equal(a, 255);
    }
    console.log("Pattern Overlay: creation, import, PSD round trip, cancel and edit passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
test().catch(error => { console.error(error); process.exit(1); });
