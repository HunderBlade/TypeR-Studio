// node scripts/test-lama-local.js. Exercise the worker without downloading LaMa.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const plane = 512 * 512;
const data = new Float32Array(3 * plane);
data[0] = 100 / 255;
data[plane] = 120 / 255;
data[plane * 2] = 130 / 255;
const session = { outputNames: ["result"], run: async () => ({ result: { data } }) };
const worker = { self: {}, importScripts() {}, Float32Array, load: async () => ({ session, ort: { Tensor: class {} } }) };
const run = vm.runInNewContext(fs.readFileSync(require.resolve("../web/lama-worker.js"), "utf8") + "\nrun", worker);

async function check() {
  const page = new Uint8ClampedArray(plane * 4).fill(255);
  page.set([46, 46, 46, 255], 4);
  const mask = new Uint8Array(plane);
  mask[0] = 1;
  const draw = async () => new Uint8ClampedArray((await run({ image: page.buffer, mask: mask.buffer })).image);
  const mono = await draw();
  assert.deepEqual([...mono.subarray(0, 4)], [115, 115, 115, 255]);
  assert.deepEqual(mono.subarray(4), page.subarray(4));

  // A single hint of colour anywhere in the input preserves LaMa's RGB output.
  page[page.length - 2] = 254;
  const colour = await draw();
  assert.deepEqual([...colour.subarray(0, 4)], [100, 120, 130, 255]);
  assert.deepEqual(colour.subarray(4), page.subarray(4));
  console.log("LaMa monochrome, colour and mask checks passed.");
}
check().catch(error => { console.error(error); process.exitCode = 1; });
