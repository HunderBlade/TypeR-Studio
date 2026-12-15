// Run with desktop/node_modules installed and Chrome available.
const assert = require("node:assert/strict");
const { boot } = require("./whats-new-demos/harness");

(async () => {
  const { page, browser, server } = await boot({
    profile: "wheel-" + process.pid,
    storage: { "typer.web.settings": JSON.stringify({ wheel: "auto" }) },
  });
  try {
    assert.equal(await page.evaluate(() => TypeRApp.setup.preferences().wheel), "zoom");
    const mac = await page.evaluate(() => TypeRApp.setup.IS_MAC);
    for (const mode of ["pan", "zoom"]) {
      const moves = await page.evaluate((mode) => {
        let timeStamp = 0;
        const moves = [];
        const navigate = TypeRApp.setup.navigationWheel(move => moves.push(move));
        const move = (deltaY, extra = {}, delay = 300) => {
          timeStamp += delay;
          navigate({ preventDefault() {}, deltaMode: 0, deltaX: 0, deltaY, timeStamp, ...extra }, mode);
        };
        move(8);
        move(-6, { deltaX: 4 }, 16);
        move(40, { wheelDeltaY: -120 }, 16);
        move(-2, { ctrlKey: true });
        move(2, { ctrlKey: true });
        move(3, { deltaMode: 1 });
        move(100, { wheelDeltaY: -120 });
        move(100, { wheelDeltaY: -120, altKey: true });
        move(40, { wheelDeltaY: -120 });
        move(-40, { wheelDeltaY: 120 }, 16);
        move(4, { wheelDeltaY: -12 });
        move(40, { wheelDeltaY: -120 }, 16);
        if (TypeRApp.setup.IS_MAC) {
          for (let i = 0; i < 10; i++) move(4, { wheelDeltaY: -10 }, i ? 8 : 300);
        }
        return moves;
      }, mode);
      assert.deepEqual(moves.slice(0, 5), [
        { pan: [-0, -8] }, { pan: [-4, 6] }, { pan: [-0, -40] },
        { zoom: -0.02 }, { zoom: 0.02 },
      ]);
      assert.deepEqual(moves.slice(5, 8), mode === "zoom"
        ? [{ zoom: 99 * 0.0015 }, { zoom: 0.15 }, { pan: [0, -100] }]
        : [{ pan: [-0, -99] }, { pan: [-0, -100] }, { zoom: 0.15 }]);
      assert.deepEqual(moves.slice(8, 10), mode === "zoom"
        ? [{ zoom: mac ? 0.06 : 0.075 }, { zoom: mac ? -0.06 : -0.075 }]
        : [{ pan: [-0, -50] }, { pan: [-0, 50] }]);
      assert.deepEqual(moves.slice(10, 12), [{ pan: [-0, -4] }, { pan: [-0, -40] }]);
      if (mac && mode === "zoom") {
        const split = moves.slice(12).reduce((sum, move) => sum + move.zoom, 0);
        assert.ok(Math.abs(split - moves[8].zoom) < 1e-10, "Ten fragments must zoom like one notch");
      }
    }
    const transitions = await page.evaluate(() => {
      const moves = [];
      const navigate = TypeRApp.setup.navigationWheel(move => moves.push(move));
      const send = (timeStamp, deltaY, extra = {}) => navigate({
        preventDefault() {}, timeStamp, deltaMode: 0, deltaX: 0, deltaY, wheelDeltaY: -3 * deltaY, ...extra,
      }, "zoom");
      send(0, 4);
      send(8, 4);
      send(16, 5, { deltaX: 2 });
      send(36, 100, { wheelDeltaY: -120 });
      send(44, -2, { ctrlKey: true });
      send(55, 4);
      send(63, 4);
      send(71, 4);
      return moves;
    });
    assert.deepEqual(transitions.slice(0, 5), [
      { pan: [-0, -4] }, { pan: [-0, -4] }, { pan: [-2, -5] }, { zoom: 0.15 }, { zoom: -0.02 },
    ]);
    assert.deepEqual(transitions.slice(5), Array(3).fill({ zoom: mac ? 0.006 : 0.075 }));
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 800;
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await TypeRApp.openChapter([new File([blob], "page.png", { type: blob.type })]);
    });
    const gesture = deltas => page.evaluate(async deltas => {
      const stage = document.querySelector("#stage");
      const view = TypeRPhotoshop.app.doc.view;
      const before = { ...view };
      for (const deltaY of deltas) {
        const event = new WheelEvent("wheel", { deltaY, clientX: 400, clientY: 300, cancelable: true });
        Object.defineProperty(event, "wheelDeltaY", { value: -3 * deltaY });
        stage.dispatchEvent(event);
      }
      await new Promise(resolve => setTimeout(resolve, 70));
      return { zoom: view.zoom / before.zoom, dy: view.y - before.y };
    }, deltas);
    assert.ok((await gesture([4])).zoom < 1, "An isolated small wheel notch must zoom the document");

    assert.deepEqual(await gesture([4, 7, 12, 6]), { zoom: 1, dy: -29 });
    assert.ok((await gesture([-4])).zoom > 1, "The mouse must zoom after a swipe");
    const repeated = await gesture([4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
    assert.ok(repeated.zoom < 1, "Repeated small wheel steps must zoom");
    if (mac) assert.ok(Math.abs(repeated.zoom - Math.exp(-40 * 0.0015)) < 1e-10);
    assert.deepEqual(await gesture([4, 4, 7, 9, 4, 2, 1]), { zoom: 1, dy: -31 });
    assert.deepEqual(await gesture([1, 1, 1, 1]), { zoom: 1, dy: -4 });
    assert.deepEqual(await gesture([1]), { zoom: 1, dy: -1 });
    console.log("Wheel and trackpad gestures OK");
  } finally {
    await browser.close();
    server.close();
  }
})();
