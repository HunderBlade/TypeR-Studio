"""python test_server.py: the limits and the answers to bad requests, without the model."""
import asyncio
import io
import threading
import uuid

import numpy as np
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

import server

APP = {"Origin": "https://typer.hayasaku.fr"}
me = lambda: {**APP, "X-Install": str(uuid.uuid4())}


def picture(width=64, height=32, kind="WEBP"):
    out = io.BytesIO()
    Image.new("RGB", (width, height), "white").save(out, kind)
    return out.getvalue()


def check_limits():
    now = [86400.0 * 10]
    limits = server.Limits(lambda: now[0])
    assert not any(limits.take("a", "1") for _ in range(server.BURST))
    assert limits.take("a", "1") == 3
    assert limits.take("b", "1") == 0, "the others aren't held back"
    now[0] += 60
    assert [limits.take("a", "1") for _ in range(21)] == [0] * 20 + [3]
    # The day's ends
    limits.people["c"] = server.PERSON_DAY
    assert limits.take("c", "2") == 86400 - 60
    limits.addresses["3"] = server.ADDRESS_DAY
    assert limits.take("d", "3") and not limits.take("d", "4")
    limits.total = server.TOTAL_DAY
    assert limits.take("e", "5")
    now[0] += 86400
    assert not limits.take("c", "3") and limits.total == 1


def check_blocks():
    # Two boxes on the same text (the better one stays) and one under the threshold
    boxes = np.zeros((40, 3), np.float32)
    boxes[:4] = np.array([[32, 32, 100], [32, 32, 100], [20, 22, 10], [12, 12, 10]])
    boxes[4], boxes[6] = [.6, .1, .2], [.1, .9, .1]
    boxes[8] = 1
    planes = np.zeros((32, 40, 40), np.float32)
    planes[0] = np.arange(1600).reshape(40, 40) / 100 - 2
    (block,) = server.blocks_of(boxes, planes, .35)
    assert block["type"] == 2 and round(block["score"], 2) == .9
    cells = np.frombuffer(server.base64.b64decode(block["cells"]), "<i2").reshape(block["h"], block["w"]) / 256
    part = planes[0][block["y"]:block["y"] + block["h"], block["x"]:block["x"] + block["w"]]
    assert block["x"] == 2 and block["y"] == 3 and np.abs(cells - part).max() < .002


async def check_service():
    gate = threading.Event()

    def detect(body, confidence):
        server.read_picture(body)
        gate.wait(5)
        return '{"blocks": []}'

    async with TestClient(TestServer(server.build(detect, server.Limits()))) as client:
        post = lambda headers, body=picture(), query="": client.post("/v1/detect" + query, data=body, headers=headers)
        gate.set()
        answer = await post(me())
        assert answer.status == 200 and await answer.json() == {"blocks": []}
        assert answer.headers["Access-Control-Allow-Origin"] == APP["Origin"]
        for kind in ("PNG", "JPEG"):
            assert (await post(me(), picture(kind=kind))).status == 200
        for headers, body, status in [
            ({**me(), "Origin": "https://example.com"}, picture(), 403),
            ({"X-Install": str(uuid.uuid4())}, picture(), 403),
            (APP, picture(), 400),
            (me(), b"not a picture", 400),
            (me(), picture()[:40], 400),
            (me(), picture(kind="GIF"), 400),
            (me(), picture(65, 32), 400),
            (me(), picture(1312, 32), 400),
            (me(), b"0" * (server.MAX_BYTES + 1), 413),
        ]:
            answer = await post(headers, body)
            assert answer.status == status and (await answer.json())["detail"], (status, answer.status)
        assert (await post(me(), query="?confidence=x")).status == 400
        before = await client.options("/v1/detect", headers={**APP, "Access-Control-Request-Method": "POST"})
        assert before.status == 204 and "X-Install" in before.headers["Access-Control-Allow-Headers"]
        # The line: two being done, twenty waiting, the next one told to come back
        gate.clear()
        line = [asyncio.ensure_future(post(me())) for _ in range(server.RUNNING + server.WAITING)]
        await asyncio.sleep(.5)
        full = await post(me())
        assert full.status == 429 and full.headers["Retry-After"] == "5"
        assert (await (await client.get("/health")).json())["running"] == 22
        gate.set()
        assert [(await one).status for one in line] == [200] * 22
        person = me()
        assert [(await post(person)).status for _ in range(server.BURST + 1)] == [200] * server.BURST + [429]


check_limits()
check_blocks()
asyncio.run(check_service())
print("The server's limits and answers are right.")
