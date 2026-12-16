// Run with node scripts/test-style-orientation.js
const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");
process.env.PORT ||= "0";

async function test() {
  const { browser, server, page } = await boot({ profile: "orientation-" + Date.now(), dpr: 1 });
  try {
    for (const tool of ["vertical", "horizontal"]) {
      const result = await page.evaluate(async (tool) => {
        const { app, ops, host, verticalOf } = TypeRPhotoshop;
        ops.newDocument({ name: "test.psd", width: 900, height: 600, resolution: 72, background: "#ffffff" });
        app.textDefaults.orientation = tool;
        const texts = ["A", "B", "C"];
        const styles = ["horizontal", "vertical", undefined].map(orientation => ({ textProps: { layerText: { orientation } } }));
        const selections = texts.map((_, i) => ({ left: i * 280, top: 50, right: i * 280 + 250, bottom: 450 }));
        await host.createTextLayersInStoredSelections({ texts, styles, selections, pointModes: [false, true, true] });
        const vertical = layer => verticalOf(layer.params.layerText);
        const pasted = texts.map(text => vertical(app.doc.state.layers.find(layer => layer.source === text)));
        const manual = ops.newText(450, 500, "D", null, app.textDefaults.orientation, ops.newTextLook({ style: styles[tool === "vertical" ? 0 : 1] }));
        ops.closeDoc(app.doc);
        return [...pasted, vertical(manual)];
      }, tool);
      assert.deepEqual(result, [false, true, tool === "vertical", tool === "vertical"]);
    }
    console.log("Mixed TypeR styles, inherited orientation and manual text passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
