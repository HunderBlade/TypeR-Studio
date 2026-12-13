// SafInk by edsseds, CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/).
// https://huggingface.co/edsseds/safink-text-seg
"use strict";

const SAFINK = {
  url: "https://huggingface.co/edsseds/safink-text-seg/resolve/cbc190753cc28637a2cd1b03bc1803a1ea8201db/seg.onnx",
  sha256: "e539068f9621abdfddd49e906621682c792e84d5ff135f400dbf36a5faa5395d",
  size: 89466750,
};
const TYPER = {
  url: "https://huggingface.co/ImSakushi/typer-text-detect/resolve/211dd6823698a6bfddc827ade4851bc0192570d3/typer-text-detect-v5.onnx",
  sha256: "70f233466cdcd874cf69138311d34cdea3592932d99944c023f70f1cec65896c",
  size: 41032133,
};
// "typer-online": the same model on TypeR's server (detect-server/), everything else here
const ONLINE = self.name === "typer-online";
const MODEL = ONLINE || self.name === "typer" ? TYPER : SAFINK;
importScripts("onnx-worker.js");

const SIZE = 1280;
// YOLO segmentation, exported without NMS. Each column holds a box,
// its class scores and the coefficients of its mask in the prototype planes.
const boxesOf = ({ data, dims }, confidence, classes = 1) => {
  const n = dims[2];
  const candidates = [];
  for (let i = 0; i < n; i++) {
    let type = 0, score = data[4 * n + i];
    for (let c = 1; c < classes; c++) {
      const value = data[(4 + c) * n + i];
      if (value > score) { type = c; score = value; }
    }
    if (score < confidence) continue;
    const x = data[i], y = data[n + i], w = data[2 * n + i], h = data[3 * n + i];
    candidates.push({ i, type, score, left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2, area: w * h });
  }
  const kept = [];
  for (const box of candidates.sort((a, b) => b.score - a.score)) {
    const duplicate = kept.some((other) => {
      const w = Math.min(box.right, other.right) - Math.max(box.left, other.left);
      const h = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
      return w > 0 && h > 0 && w * h > 0.7 * (box.area + other.area - w * h);
    });
    if (!duplicate) kept.push(box);
    if (kept.length === 300) break;
  }
  return kept;
};

// An incomplete detection touching a cut can lie entirely inside the full one.
// Prefer the complete block even when the fragment scored higher.
const mergeBlocks = (blocks) => {
  const kept = [];
  const area = (b) => (b.right - b.left) * (b.bottom - b.top);
  for (const b of blocks.sort((a, b) => a.clipped - b.clipped || b.score - a.score)) {
    const duplicate = kept.some((a) => {
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w <= 0 || h <= 0) return false;
      const overlap = w * h;
      if (a.tile === b.tile) return a.type !== b.type && overlap > 0.55 * (area(a) + area(b) - overlap);
      return overlap > 0.5 * (area(a) + area(b) - overlap) || (b.clipped && overlap > 0.75 * area(b));
    });
    if (!duplicate) kept.push(b);
  }
  return kept.map(({ tile, clipped, ...box }) => box);
};

// Each block kept, with the part of its mask under it: `cells`, the logits of the prototype planes
// from (x, y), w by h. Their margin leaves room for rounding the box to the page's pixels.
const MARGIN = 3;
const blocksOf = (boxes, proto, confidence, classes, inputW, inputH) => {
  const [, channels, ph, pw] = proto.dims;
  if (boxes.dims[1] !== 4 + classes + channels) throw new Error("Unexpected segmentation output");
  return boxesOf(boxes, confidence, classes).map((box) => {
    const x = Math.max(0, Math.floor(box.left * pw / inputW) - MARGIN), y = Math.max(0, Math.floor(box.top * ph / inputH) - MARGIN);
    const w = Math.min(pw, Math.floor(box.right * pw / inputW) + MARGIN + 2) - x, h = Math.min(ph, Math.floor(box.bottom * ph / inputH) + MARGIN + 2) - y;
    const cells = new Float32Array(Math.max(0, w) * Math.max(0, h));
    for (let c = 0; c < channels; c++) {
      const weight = boxes.data[(4 + classes + c) * boxes.dims[2] + box.i];
      for (let row = 0; row < h; row++) {
        const from = (c * ph + y + row) * pw + x;
        for (let k = 0; k < w; k++) cells[row * w + k] += weight * proto.data[from + k];
      }
    }
    return { ...box, x, y, w, h, cells };
  });
};

// Interpolate the logits at page pixel centres before thresholding. A positive one means a
// probability > 0.5. `found`: blocksOf's, or the server's.
const paint = (mask, pageWidth, tile, found, blocks) => {
  const { x, y, width, height, sx, sy, padX, padY, inputW, inputH } = tile;
  const pw = inputW / 4, ph = inputH / 4;
  for (const box of found) {
    if (box.w <= 0 || box.h <= 0) continue;
    const within = (value, count) => Math.max(0, Math.min(count - 1, value));
    const px = (u) => within(((u + 0.5) * sx + padX) * pw / inputW - 0.5 - box.x, box.w);
    const py = (v) => within(((v + 0.5) * sy + padY) * ph / inputH - 0.5 - box.y, box.h);
    const left = Math.max(0, Math.round((box.left - padX) / sx));
    const top = Math.max(0, Math.round((box.top - padY) / sy));
    const right = Math.min(width, Math.round((box.right - padX) / sx));
    const bottom = Math.min(height, Math.round((box.bottom - padY) / sy));
    if (left >= right || top >= bottom) continue;
    const stride = blocks ? right - left : pageWidth;
    const target = blocks ? new Uint8Array(stride * (bottom - top)) : mask;
    const origin = blocks ? -top * stride - left : y * stride + x;
    const { cells } = box;
    for (let v = top; v < bottom; v++) {
      const fy = py(v), a = Math.floor(fy) * box.w, b = Math.ceil(fy) * box.w, dy = fy - Math.floor(fy);
      for (let u = left; u < right; u++) {
        const fx = px(u), l = Math.floor(fx), r = Math.ceil(fx), dx = fx - l;
        const upper = cells[a + l] * (1 - dx) + cells[a + r] * dx;
        const lower = cells[b + l] * (1 - dx) + cells[b + r] * dx;
        if (upper * (1 - dy) + lower * dy > 0) target[origin + v * stride + u] = 1;
      }
    }
    if (blocks) {
      const clipped = left <= 2 || top <= 2 || right >= width - 2 || bottom >= height - 2;
      blocks.push({ left: x + left, top: y + top, right: x + right, bottom: y + bottom, type: box.type, score: box.score, clipped, tile, mask: target });
    }
  }
  return found.length;
};

// The picture sent to the server, which answers as blocksOf does, the logits 256 times larger
// in whole numbers. Busy for a few seconds only: asked again, then left to this device.
const PATIENCE = 10;
const TRIES = 4;
const TIMEOUT = 30000;
const ask = async (canvas, { api, install, confidence }) => {
  const body = await canvas.convertToBlob({ type: "image/webp", quality: 0.95 });
  for (let tries = 1; ; tries++) {
    let response, answer;
    try {
      response = await fetch(`${api}/v1/detect?confidence=${confidence}`, {
        method: "POST", body, headers: { "Content-Type": body.type, "X-Install": install }, signal: AbortSignal.timeout(TIMEOUT),
      });
      answer = await response.json();
    } catch (error) {
      throw Object.assign(new Error(error.message), { kind: "network" });
    }
    if (response.ok) {
      return answer.blocks.map((box) => {
        const bytes = new DataView(Uint8Array.from(atob(box.cells), (c) => c.charCodeAt(0)).buffer);
        return { ...box, cells: Float32Array.from({ length: box.w * box.h }, (_, i) => bytes.getInt16(i * 2, true) / 256) };
      });
    }
    const retry = Number(response.headers.get("Retry-After")) || 0;
    if (response.status !== 429 || retry > PATIENCE || tries === TRIES) throw Object.assign(new Error(answer.detail), { kind: response.status === 429 ? "quota" : "other", retry });
    await new Promise((resolve) => setTimeout(resolve, retry * 1000));
  }
};

// Overlap strips so a line at the boundary still has context on one side.
function* tiles(width, height, limit = Infinity) {
  const vertical = height >= width;
  const length = Math.max(width, height);
  const short = Math.min(width, height);
  const span = Math.min(length, Math.max(short, limit), Math.max(512, 2 * short));
  const steps = Math.ceil((length - span) / (span * 0.85));
  for (let i = 0; i <= steps; i++) {
    const at = Math.round(i * (length - span) / (steps || 1));
    yield vertical ? { x: 0, y: at, width, height: span } : { x: at, y: 0, width: span, height };
  }
}

const run = async ({ data, width, height, confidence, api, install }) => {
  let { ort, session, device } = ONLINE ? { device: "online" } : await load();
  const started = performance.now();
  const blocks = MODEL === TYPER ? [] : null;
  const mask = blocks ? null : new Uint8Array(width * height);
  let count = 0;
  for (const tile of tiles(width, height, blocks ? 2048 : Infinity)) {
    const scale = SIZE / Math.max(tile.width, tile.height);
    const w = Math.max(1, Math.round(tile.width * scale)), h = Math.max(1, Math.round(tile.height * scale));
    const inputW = Math.ceil(w / 32) * 32, inputH = Math.ceil(h / 32) * 32;
    const padX = Math.floor((inputW - w) / 2), padY = Math.floor((inputH - h) / 2);
    const source = new OffscreenCanvas(tile.width, tile.height);
    source.getContext("2d").putImageData(new ImageData(data, width, height), -tile.x, -tile.y);
    const ctx = new OffscreenCanvas(inputW, inputH).getContext("2d");
    ctx.fillStyle = "#727272";
    ctx.fillRect(0, 0, inputW, inputH);
    ctx.drawImage(source, padX, padY, w, h);
    Object.assign(tile, { inputW, inputH, padX, padY, sx: w / tile.width, sy: h / tile.height });
    if (ONLINE) {
      count += paint(null, width, tile, await ask(ctx.canvas, { api, install, confidence }), blocks);
      continue;
    }
    const rgba = ctx.getImageData(0, 0, inputW, inputH).data;
    const plane = inputW * inputH;
    const rgb = new Float32Array(3 * plane);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < plane; i++) rgb[c * plane + i] = rgba[i * 4 + c] / 255;
    }
    const input = new ort.Tensor("float32", rgb, [1, 3, inputH, inputW]);
    let outputs;
    try {
      outputs = await session.run({ images: input });
    } catch (error) {
      // Some adapters accept the model, then fail on the first dynamic shape.
      if (device !== "webgpu") throw error;
      await session.release().catch(() => {});
      ({ session, device } = await load(true));
      outputs = await session.run({ images: input });
    } finally {
      input.dispose();
    }
    try {
      count += paint(mask, width, tile, blocksOf(outputs.output0, outputs.output1, confidence, blocks ? 4 : 1, inputW, inputH), blocks);
    } finally {
      for (const output of Object.values(outputs)) output.dispose();
    }
  }
  const seconds = (performance.now() - started) / 1000;
  if (blocks) {
    const merged = mergeBlocks(blocks);
    return { blocks: merged, count: merged.length, seconds, device };
  }
  return { mask, count, seconds, device };
};

self.onmessage = async ({ data }) => {
  progressOf = (progress) => self.postMessage({ progress });
  try {
    const result = await run(data);
    self.postMessage(result, result.mask ? [result.mask.buffer] : result.blocks.map((b) => b.mask.buffer));
  } catch (error) {
    self.postMessage({ error: error.message, kind: error.kind, retry: error.retry });
  }
};
