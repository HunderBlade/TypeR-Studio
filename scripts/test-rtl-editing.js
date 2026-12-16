// The canvas draws the caret, but a textarea moves it. Exercise both on a reopened PSD.
const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");
process.env.PORT ||= "0";

async function test() {
  const { browser, server, page } = await boot({ profile: "rtl-" + Date.now(), dpr: 1 });
  try {
    const caret = () => page.evaluate(() => {
      const editor = document.querySelector("#editor");
      const layer = TypeRApp.activeLayer();
      const lines = TypeRPhotoshop.caretLines(layer, TypeRPhotoshop.app.doc);
      const line = lines.find(item => item.start <= editor.selectionStart && item.end >= editor.selectionStart);
      return { from: editor.selectionStart, to: editor.selectionEnd, x: line.xs[editor.selectionStart - line.start], text: editor.value };
    });
    for (const [text, direction] of [
      ["لایه سوم،\nدریای زیر صفر", "dirLeftToRight"],
      ["مرحبا بالعالم", "dirRightToLeft"],
      ["Bonjour", "dirLeftToRight"],
    ]) {
      const rtl = text !== "Bonjour";
      const start = text.lastIndexOf("\n") + 1;
      const at = start + 3;
      const mac = await page.evaluate(async ({ text, direction, at }) => {
        const { ops, app } = TypeRPhotoshop;
        ops.newDocument({ name: "test.psd", width: 480, height: 320, resolution: 72, background: "#ffffff" });
        const source = ops.newText(240, 110, text.replace(/\n/g, "\r"));
        source.params.layerText.paragraphStyleRange[0].paragraphStyle.directionType = direction;
        const file = new File([await TypeRPSD.write(app.doc)], "01.psd");
        ops.closeDoc(app.doc);
        const doc = await ops.openBlob(file, file.name);
        const layer = doc.state.layers.find(item => item.kind === "text");
        if (layer.params.layerText.paragraphStyleRange[0].paragraphStyle.directionType !== direction) throw new Error("PSD lost paragraph direction");
        TypeRApp.beginEdit(layer);
        document.querySelector("#editor").setSelectionRange(at, at);
        return /mac/i.test(navigator.platform);
      }, { text, direction, at });
      const before = await caret();
      await page.keyboard.press("ArrowRight");
      const right = await caret();
      assert.ok(right.x > before.x, "Right moved left in " + text);
      assert.equal(right.from, at + (rtl ? -1 : 1));
      await page.keyboard.press("Shift+ArrowLeft");
      const selected = await caret();
      assert.equal(selected.to - selected.from, 1);
      await page.keyboard.insertText("!");
      const edited = await caret();
      assert.equal(edited.text, text.slice(0, selected.from) + "!" + text.slice(selected.to));
      await page.keyboard.press("Backspace");
      assert.equal((await caret()).from, selected.from);
      if (mac) {
        await page.keyboard.press("Meta+ArrowRight");
        assert.equal((await caret()).from, rtl ? start : text.length - 1);
        await page.keyboard.press("Meta+Shift+ArrowLeft");
        const line = await caret();
        assert.deepEqual([line.from, line.to], [start, text.length - 1]);
      }
      await page.evaluate(() => {
        TypeRApp.endEdit();
        TypeRPhotoshop.ops.closeDoc(TypeRPhotoshop.app.doc);
      });
    }
    console.log("Persian, Arabic and Latin PSD editing passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
