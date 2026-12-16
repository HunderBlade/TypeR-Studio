// Exercise the same message port as Discord against the real Studio editor and session store.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot } from "../scripts/whats-new-demos/harness.js";

const bridge = readFileSync("dist/typeRStudio.desktop/bridge.js", "utf8");
const font = readFileSync("../assets/fonts/bangers-400.woff2");
const { page, browser, server } = await boot({ profile: "vencord", dpr: 1, query: "#discord" });
try {
    page.setDefaultTimeout(10000);
    const connect = async () => {
        await page.waitForFunction(() => window.TypeRApp?.booted);
        assert.equal(await page.evaluate(`(${bridge})(null, false, true)`), true);
        const info = await page.evaluate(async bytes => {
            const face = { postscriptName: "TestLocal-Regular", family: "Test Local", fullName: "Test Local Regular", style: "Regular" };
            const { port1, port2 } = new MessageChannel();
            window.request = data => new Promise(resolve => {
                port1.onmessage = ({ data }) => {
                    if (data.fontRequest) {
                        const detail = data.name === null ? [face] : data.name === face.postscriptName ? bytes : null;
                        window.dispatchEvent(new CustomEvent("typer-font-" + data.fontRequest, { detail }));
                        return;
                    }
                    if (data.progress || (data.active && !data.ready && data.opened == null)) return;
                    resolve(data);
                };
                if (data) port1.postMessage(data);
                else if (data !== false) window.postMessage(location.hash, location.origin, [port2]);
            });
            window.send = data => port1.postMessage(data);
            return window.request();
        }, font.toString("base64"));
        assert.ok(info.ready);
        assert.equal(info.fontCount, 1);
        const loaded = await page.evaluate(async () => {
            const buffer = await TypeRFonts.editingBuffer("TestLocal-Regular");
            return Array.from(new Uint8Array(buffer));
        });
        assert.deepEqual(Buffer.from(loaded), font);
    };
    const open = (source, ...names) => page.evaluate(([source, names]) =>
        request({ source, archive: source === "zip", files: names.map(name => new File([window.psd], name)) }), [source, names]);
    const tabs = () => page.evaluate(() => TypeRPhotoshop.app.docs.map(doc => doc.name + (TypeRPhotoshop.isDirty(doc) ? "*" : "")));
    const edit = () => page.evaluate(() => { TypeRPhotoshop.ops.newText(30, 30, "Edit"); });
    const saved = value => page.evaluate(value => send({ saved: value }), value);
    const output = () => page.evaluate(async () => {
        const { file, source, error } = await request({ export: true });
        if (error) throw Error(error);
        return [file.name, source];
    });
    const batch = () => page.evaluate(async () => {
        const { batch, source, error } = await request({ export: "batch" });
        return error || [source, ...batch.map(file => file.name)];
    });
    const shortcut = async (keys, action) => {
        await page.evaluate(() => { window.response = request(false); });
        await page.keyboard.press(keys);
        await page.waitForFunction(async () => (await Promise.race([window.response, Promise.resolve(null)]))?.shortcut);
        assert.equal(await page.evaluate(async () => (await window.response).shortcut), action);
    };
    const flush = async () => {
        await page.evaluate(() => TypeRSession.flush());
        await page.waitForFunction(() => TypeRPhotoshop.app.docs.every(doc => TypeRSession.isKept(doc)));
    };
    const makePSD = () => page.evaluate(async () => {
        const { ops } = TypeRPhotoshop;
        const doc = ops.newDocument({ name: "sample.psd", width: 120, height: 100, resolution: 72, background: "#ffffff" });
        window.psd = await TypeRPSD.write(doc, doc.name);
        ops.closeDoc(doc);
    });

    const preferences = { "typer.web.settings": JSON.stringify({ wheel: "zoom", wheelSpeed: "fast" }) };
    await Promise.all([
        page.waitForEvent("load"),
        page.evaluate(`(${bridge})(${JSON.stringify({ preferences })}, true)`)
    ]);
    await connect();
    await makePSD();
    assert.equal((await open("one", "a.psd")).opened, 1);
    const wheel = await page.evaluate(() => {
        let move;
        TypeRApp.setup.navigationWheel(value => { move = value; })(new WheelEvent("wheel", { deltaY: 3, deltaMode: 1 }));
        return move;
    });
    assert.ok(Math.abs(wheel.zoom - 3 * 33 * 2 * 0.0015) < 1e-8);
    await shortcut("Alt+Shift+KeyM", "minimize");
    await shortcut("Alt+Shift+KeyO", "studio");
    await shortcut("Alt+Shift+KeyC", "compact");
    await shortcut("Control+Shift+Enter", "draft");
    await shortcut("Control+Alt+Shift+Enter", "batch");
    const dimensions = () => page.evaluate(() => ({
        width: document.getElementById("stage").clientWidth,
        tools: document.getElementById("tools").clientWidth,
        layout: localStorage.getItem("typer.web.layout")
    }));
    const normal = await dimensions();
    const toggle = () => page.evaluate(async () => (await request({ toggleCompact: true })).compact);
    assert.equal(await toggle(), true);
    const compact = await dimensions();
    assert.ok(compact.width > normal.width);
    assert.equal(compact.tools, normal.tools);
    assert.equal(compact.layout, normal.layout);
    assert.equal(await toggle(), false);
    assert.deepEqual(await dimensions(), normal);
    await toggle();
    await edit();
    assert.deepEqual(await output(), ["a.psd", "one"]);
    await saved(false);
    // Send a real ZIP immediately, like Discord. A direct call to onmessage after
    // importing the worker misses races during WebAssembly initialization.
    const dir = mkdtempSync(join(tmpdir(), "typer-archive-"));
    try {
        const bytes = Buffer.from(await page.evaluate(() => Array.from(new Uint8Array(window.psd))));
        const names = ["02.psd", "01.psd", "03.psd"];
        for (const name of names) writeFileSync(join(dir, name), bytes);
        const zip = execFileSync("zip", ["-q", "-", ...names], { cwd: dir });
        const script = readFileSync("dist/typeRStudio.desktop/archive.js", "utf8");
        const result = await page.evaluate(async ([script, base64]) => {
            const url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
            const worker = new Worker(url, { type: "module" });
            try {
                const files = await new Promise((resolve, reject) => {
                    const timeout = setTimeout(() => reject(Error("Archive sans réponse")), 5000);
                    worker.onerror = event => reject(Error(event.message));
                    worker.onmessage = ({ data }) => {
                        clearTimeout(timeout);
                        if (data.error) reject(Error(data.error));
                        else resolve(data.files);
                    };
                    const data = Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer;
                    worker.postMessage(data, [data]);
                });
                return request({ source: "zip", archive: true, files });
            } finally {
                worker.terminate();
                URL.revokeObjectURL(url);
            }
        }, [script, zip.toString("base64")]);
        assert.equal(result.opened, names.length);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.deepEqual(await tabs(), ["a.psd*", "01.psd", "02.psd", "03.psd"]);
    assert.match(await batch(), /Aucune page/);
    await edit();
    assert.deepEqual(await output(), ["01.psd", "zip"]);
    await edit();
    await saved(true);
    assert.deepEqual(await batch(), ["zip", "01.psd"]);
    await page.evaluate(() => TypeRApp.switchDoc(TypeRPhotoshop.app.docs[2]));
    await edit();
    assert.deepEqual(await output(), ["02.psd", "zip"]);
    await saved(true);
    assert.deepEqual(await batch(), ["zip", "01.psd", "02.psd"]);
    await flush();
    await page.reload();
    await connect();
    assert.equal((await dimensions()).width, compact.width);
    assert.deepEqual(await batch(), ["zip", "01.psd", "02.psd"]);
    await makePSD();
    await open("one", "a.psd");
    assert.deepEqual(await tabs(), ["a.psd*", "01.psd*"]);
    assert.deepEqual(await output(), ["a.psd", "one"]);
    await saved(true);
    await open("two", "a.psd");
    assert.deepEqual(await tabs(), ["01.psd*", "a.psd"]);
    assert.deepEqual(await output(), ["a.psd", "two"]);
    await saved(false);
    const failed = await page.evaluate(() => request({ source: "bad", files: [new File(["broken"], "bad.psd")] }));
    assert.equal(failed.opened, 0);
    assert.deepEqual(await tabs(), ["01.psd*", "a.psd"]);
    console.log("OK · Raccourcis, mode compact, molette, PSD, brouillon groupé, récupération, annulation, modification pendant l’écriture et fichier illisible");
} finally {
    await browser.close();
    server.close();
}
