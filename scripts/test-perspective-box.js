// Exercise the Move tool's actual handles on a non-affine text surface.
const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");
process.env.PORT ||= "0";

async function test() {
  const { browser, server, page } = await boot({ profile: "perspective-box-" + Date.now(), dpr: 1 });
  try {
    const read = () => page.evaluate(() => {
      const layer = TypeRApp.activeLayer();
      const { relative } = TypeRPhotoshop.layoutLayer(layer, TypeRPhotoshop.app.doc);
      return { middle: TypeRPhotoshop.surfaceOf(layer.warp).flat(0.5, 0.5), warp: layer.warp, lines: relative.lines.length, frame: relative.frame, ink: relative.box, overflow: relative.overflow };
    });
    const drag = async (index, dx, dy, midDrag) => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const b = await page.locator("#handles rect.handle").nth(index).boundingBox();
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      if (midDrag) {
        await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
        await midDrag();
      }
      await page.mouse.move(x + dx, y + dy, { steps: 6 });
      await page.mouse.up();
    };
    for (const auto of [false, true]) {
      await page.evaluate(auto => {
        const { ops, app } = TypeRPhotoshop;
        ops.newDocument({ name: "Perspective", width: 800, height: 600, resolution: 72, background: "#ffffff" });
        app.textDefaults.size = 24;
        const text = ops.newText(180, 160, "ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN", { width: 420, height: 250, verticalAlign: "center" });
        if (auto) {
          ops.addSurface({ corners: [[20, 50], [760, 10], [780, 580], [40, 540]], unit: [740, 530] });
        } else {
          ops.startTextWarp(text.id);
          const base = TypeRApp.activeLayer();
          ops.setTextWarp(base, { ...base.warp, corners: [[180, 180], [600, 125], [620, 420], [145, 385]] });
        }
        TypeRApp.setTool("move");
      }, auto);
      const before = await read();
      await drag(3, -160, 0);
      const side = await read();
      assert.ok(side.frame.width < before.frame.width && side.lines > before.lines);
      assert.equal(side.overflow, false);
      assert.equal(side.frame.height, before.frame.height);
      assert.deepEqual(side.warp.auto, before.warp.auto);
      assert.equal(Boolean(side.warp.auto), auto);
      assert.ok(Math.abs(side.ink.top + side.ink.bottom - side.frame.height) < 0.01);
      for (const i of [0, 3]) assert.ok(Math.hypot(...side.warp.corners[i].map((x, j) => x - before.warp.corners[i][j])) < 0.01);
      await page.evaluate(() => TypeRPhotoshop.ops.undo());
      assert.deepEqual((await read()).warp, before.warp);
      await drag(3, -120, 0, async () => {
        assert.ok((await read()).frame.width < before.frame.width);
        await page.keyboard.down("Shift");
      });
      const stretched = await read();
      assert.deepEqual(stretched.frame, before.frame);
      assert.equal(stretched.lines, before.lines);
      assert.ok(stretched.warp.corners[1][0] < before.warp.corners[1][0]);
      await page.evaluate(() => TypeRPhotoshop.ops.undo());
      assert.deepEqual((await read()).warp, before.warp);
      await drag(5, 0, 60, async () => {
        const vertical = await read();
        assert.deepEqual(vertical.frame, before.frame);
        assert.ok(vertical.warp.corners[2][1] > before.warp.corners[2][1]);
        await page.keyboard.up("Shift");
      });
      assert.ok((await read()).frame.height > before.frame.height);
      await page.evaluate(() => TypeRPhotoshop.ops.undo());
      await page.keyboard.down("Alt");
      await drag(5, 0, 25);
      await page.keyboard.up("Alt");
      const taller = await read();
      assert.ok(taller.frame.height > before.frame.height);
      assert.ok(Math.hypot(...taller.middle.map((x, i) => x - before.middle[i])) < 0.01);
      await page.evaluate(() => TypeRPhotoshop.ops.undo());
      await drag(4, -60, -40);
      const corner = await read();
      assert.deepEqual(corner.frame, before.frame);
      assert.ok(corner.warp.corners[2][0] < before.warp.corners[2][0]);
      await page.evaluate(() => TypeRPhotoshop.ops.closeDoc(TypeRPhotoshop.app.doc));
    }
    await page.evaluate(() => {
      const { ops, app } = TypeRPhotoshop;
      ops.newDocument({ name: "Point", width: 800, height: 600, resolution: 72, background: "#ffffff" });
      app.textDefaults.size = 46;
      const text = ops.newText(400, 280, "ONE TWO THREE FOUR");
      ops.startTextWarp(text.id);
      TypeRApp.setTool("move");
    });
    const point = await read();
    assert.equal(point.frame, null);
    await drag(7, 150, 0);
    const box = await read();
    assert.ok(box.lines > 1 && !box.overflow);
    assert.equal(box.warp.source.height, box.frame.height);
    console.log("Perspective text handles passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
