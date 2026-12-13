"""TypeR's online text detection: the model behind Detect Text's "Online (TypeR)".

The app shrinks each page to what the model reads (1280 px at most) and sends that picture. The
answer is the blocks of text found, each with the part of its mask the app needs to draw the
letters' outline at the page's own size (web/textmask-worker.js). Pages stay in memory for the
time of the answer: nothing is written, and neither pages nor addresses are logged.

    pip install -r requirements.txt
    python server.py            # http://127.0.0.1:8791

Settings, from the environment: PORT, MODEL (path of the .onnx, downloaded there the first time),
PROXY=1 behind a web server that sets X-Real-IP.
"""
import asyncio
import base64
import concurrent.futures
import hashlib
import io
import ipaddress
import json
import logging
import math
import os
import pathlib
import re
import time
import urllib.request

# Read when onnxruntime is imported: nothing about this service goes to its makers
os.environ["ORT_DISABLE_TELEMETRY"] = "1"

import numpy as np
import onnxruntime
from aiohttp import web
from PIL import Image

MODEL_URL = "https://huggingface.co/ImSakushi/typer-text-detect/resolve/211dd6823698a6bfddc827ade4851bc0192570d3/typer-text-detect-v5.onnx"
MODEL_SHA256 = "70f233466cdcd874cf69138311d34cdea3592932d99944c023f70f1cec65896c"
MODEL = pathlib.Path(os.environ.get("MODEL", pathlib.Path(__file__).with_name("typer-text-detect-v5.onnx")))
SOURCE = "https://github.com/ScanR/TypeR-Studio/tree/main/detect-server"
PROXY = os.environ.get("PROXY") == "1"

# A pass is one picture: a page, or one part of a long strip
BURST, PER_MINUTE = 60, 20      # for one install
PERSON_DAY = 500
ADDRESS_DAY = 1500              # a whole team can share an address
TOTAL_DAY = 20000
RUNNING, WAITING = 2, 20
MAX_BYTES = 6_000_000           # a 1280 px picture, even without loss
SIDE = 1280

CLASSES, CHANNELS = 4, 32
ORIGINS = re.compile(r"https://typer\.hayasaku\.fr|typer://app|http://(localhost|127\.0\.0\.1)(:\d+)?")
INSTALL = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
log = logging.getLogger("detect")


class Limits:
    """Who sent how much. Only in memory, and forgotten each day."""

    def __init__(self, clock=time.time):
        self.clock = clock
        self.day = None
        self.total = 0
        self.turn()

    def turn(self):
        day = int(self.clock() // 86400)
        if day == self.day:
            return
        if self.total:
            log.info("%d pictures from %d installs", self.total, len(self.people))
        self.day, self.total = day, 0
        self.people, self.addresses, self.buckets = {}, {}, {}

    def take(self, install, address):
        """Counts one picture. Returns 0, or the seconds to wait when it's refused."""
        self.turn()
        now = self.clock()
        if (self.total >= TOTAL_DAY or self.people.get(install, 0) >= PERSON_DAY
                or self.addresses.get(address, 0) >= ADDRESS_DAY):
            return math.ceil((self.day + 1) * 86400 - now)
        left, at = self.buckets.get(install, (BURST, now))
        left = min(BURST, left + (now - at) * PER_MINUTE / 60)
        if left < 1:
            return math.ceil((1 - left) * 60 / PER_MINUTE)
        self.buckets[install] = (left - 1, now)
        self.people[install] = self.people.get(install, 0) + 1
        self.addresses[address] = self.addresses.get(address, 0) + 1
        self.total += 1
        return 0


def address_of(request):
    address = request.headers.get("X-Real-IP", "") if PROXY else request.remote
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return "?"
    # One home holds a whole /64 in IPv6
    return str(ip if ip.version == 4 else ipaddress.ip_network((ip, 64), strict=False))


def read_picture(body):
    """RGB, 0 to 1, as the model takes it."""
    image = Image.open(io.BytesIO(body), formats=("WEBP", "JPEG", "PNG"))
    if not all(0 < side <= SIDE and side % 32 == 0 for side in image.size):
        raise ValueError("The picture's sides must be multiples of 32, up to 1280.")
    pixels = np.asarray(image.convert("RGB"), np.float32) / 255
    return pixels.transpose(2, 0, 1)[None]


def blocks_of(boxes, planes, confidence):
    """The same choice as boxesOf in web/textmask-worker.js, and each block's part of the mask."""
    scores = boxes[4:4 + CLASSES]
    best = scores.max(0)
    order = np.flatnonzero(best >= confidence)
    order = order[np.argsort(-best[order], kind="stable")]
    cx, cy, w, h = boxes[:4]
    left, top, right, bottom, area = cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, w * h
    kept = []
    for i in order:
        k = np.array(kept, int)
        both = (np.clip(np.minimum(right[i], right[k]) - np.maximum(left[i], left[k]), 0, None)
                * np.clip(np.minimum(bottom[i], bottom[k]) - np.maximum(top[i], top[k]), 0, None))
        if not (both > 0.7 * (area[i] + area[k] - both)).any():
            kept.append(i)
        if len(kept) == 300:
            break
    found = []
    for i in kept:
        # 4 px a cell, and a margin for the app's rounding to the page's pixels
        x0, y0 = (max(0, int(v // 4) - 3) for v in (left[i], top[i]))
        x1 = min(planes.shape[2], int(right[i] // 4) + 5)
        y1 = min(planes.shape[1], int(bottom[i] // 4) + 5)
        if x0 >= x1 or y0 >= y1:
            continue
        cells = np.tensordot(boxes[4 + CLASSES:, i], planes[:, y0:y1, x0:x1], 1)
        cells = np.clip(np.rint(cells * 256), -32768, 32767).astype("<i2")
        found.append({
            "type": int(scores[:, i].argmax()), "score": float(best[i]),
            "left": float(left[i]), "top": float(top[i]), "right": float(right[i]), "bottom": float(bottom[i]),
            "x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0, "cells": base64.b64encode(cells.tobytes()).decode(),
        })
    return found


class Detector:
    def __init__(self):
        if not MODEL.exists():
            log.info("Downloading the model")
            part = MODEL.with_suffix(".part")
            urllib.request.urlretrieve(MODEL_URL, part)
            part.replace(MODEL)
        data = MODEL.read_bytes()
        if hashlib.sha256(data).hexdigest() != MODEL_SHA256:
            raise SystemExit(f"{MODEL} isn't the expected model.")
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 2
        # Pages of every shape would each keep their own memory
        options.enable_mem_pattern = False
        options.enable_cpu_mem_arena = False
        self.session = onnxruntime.InferenceSession(data, options, providers=["CPUExecutionProvider"])

    def __call__(self, body, confidence):
        started = time.perf_counter()
        boxes, planes = self.session.run(["output0", "output1"], {"images": read_picture(body)})
        return json.dumps({"blocks": blocks_of(boxes[0], planes[0], confidence),
                           "seconds": round(time.perf_counter() - started, 3)})


def build(detect, limits):
    pool = concurrent.futures.ThreadPoolExecutor(RUNNING)
    held = 0

    @web.middleware
    async def cors(request, handler):
        origin = request.headers.get("Origin", "")
        allowed = ORIGINS.fullmatch(origin)
        try:
            response = web.Response(status=204) if request.method == "OPTIONS" else await handler(request)
        except web.HTTPException as error:
            response = web.json_response({"detail": error.text}, status=error.status)
        if allowed:
            response.headers.update({
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Methods": "GET, POST",
                "Access-Control-Allow-Headers": "Content-Type, X-Install",
                "Access-Control-Expose-Headers": "Retry-After",
                "Access-Control-Max-Age": "86400",
                "Vary": "Origin",
            })
        return response

    def later(detail, seconds):
        return web.json_response({"detail": detail}, status=429, headers={"Retry-After": str(seconds)})

    async def health(request):
        limits.turn()
        return web.json_response({"status": "ok", "running": held, "today": limits.total, "source": SOURCE})

    async def find(request):
        nonlocal held
        if not ORIGINS.fullmatch(request.headers.get("Origin", "")):
            raise web.HTTPForbidden(text="This service is for TypeR Studio.")
        install = request.headers.get("X-Install", "")
        if not INSTALL.fullmatch(install):
            raise web.HTTPBadRequest(text="X-Install is missing.")
        try:
            confidence = min(0.95, max(0.05, float(request.query.get("confidence", "0.35"))))
        except ValueError:
            raise web.HTTPBadRequest(text="The confidence isn't a number.")
        if held >= RUNNING + WAITING:
            return later("Too many pages at once.", 5)
        # Held from here on, so pictures being received are counted in the line too
        held += 1
        try:
            body = await asyncio.wait_for(request.read(), 30)
            wait = limits.take(install, address_of(request))
            if wait:
                return later("Too many pages for now.", wait)
            try:
                answer = await asyncio.get_running_loop().run_in_executor(pool, detect, body, confidence)
            except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
                raise web.HTTPBadRequest(text=str(error) or "The picture can't be read.")
        except asyncio.TimeoutError:
            raise web.HTTPRequestTimeout(text="The picture took too long to come.")
        finally:
            held -= 1
        response = web.json_response(text=answer)
        response.enable_compression()
        return response

    app = web.Application(client_max_size=MAX_BYTES, middlewares=[cors])
    app.router.add_get("/health", health)
    app.router.add_post("/v1/detect", find)
    app.router.add_route("OPTIONS", "/v1/detect", lambda request: web.Response())
    return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    web.run_app(build(Detector(), Limits()), host="127.0.0.1", port=int(os.environ.get("PORT", 8791)), access_log=None)
