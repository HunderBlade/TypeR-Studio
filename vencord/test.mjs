import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transform } from "esbuild";
import vm from "node:vm";
import { createRequire } from "node:module";
import { Database } from "@jsprismarine/leveldb";
import { desktopProfile } from "./dist/typeRStudio.desktop/styles.js";

const dir = mkdtempSync(join(tmpdir(), "typer-tests-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const psd = new Uint8Array(43);
psd.set([56,66,80,83,0,1,0,0,0,0,0,0,0,3,0,0,0,1,0,0,0,1,0,8,0,3]);
psd[40] = 255;
mkdirSync(join(dir, "pages"));
writeFileSync(join(dir, "page.psd"), psd);
writeFileSync(join(dir, "pages/page.psd"), psd);
writeFileSync(join(dir, "notes.txt"), "test");

let result;
globalThis.self = { postMessage: value => { result = value; } };
await import("./dist/typeRStudio.desktop/archive.js");
async function archive(ext, files) {
    const path = join(dir, files.length + "." + ext);
    execFileSync(ext, [...(ext === "zip" ? ["-q"] : ["a", "-idq"]), path, ...files], { cwd: dir });
    await self.onmessage({ data: readFileSync(path) });
    return result;
}
for (const ext of ["zip", "rar"]) test(ext + " avec homonymes et fichier texte", async () => {
    const { files } = await archive(ext, ["page.psd", "pages/page.psd", "notes.txt"]);
    assert.deepEqual(files.map(f => f.name), ["page.psd", "page (2).psd"]);
    for (const file of files) assert.deepEqual(new Uint8Array(await file.arrayBuffer()), psd);
});
test("archive sans PSD", async () => assert.match((await archive("zip", ["notes.txt"])).error, /Aucun PSD/));

test("export vers le brouillon d’origine ou vers le disque", async () => {
    const source = readFileSync("typeRStudio.desktop/index.tsx", "utf8").replace(/^import .*$/gm, "");
    const { code } = await transform(source, { loader: "tsx", jsxFactory: "jsx", format: "cjs" });
    const nodes = [];
    const uploads = [];
    const fontRequests = [];
    let saved;
    let saveOK = true;
    let transfer, keydown;
    let accepted = Infinity;
    let selected = "ailleurs";
    const file = new File([psd], "page.psd");
    let port;
    class Element {
        style = {};
        append() {}
        setAttribute(name, value) { this[name] = value; }
        focus() {}
        remove() {}
        contentWindow = { postMessage(_id, _origin, [p]) { port = p; } };
    }
    const context = {
        module: {}, setTimeout, clearTimeout, navigator: { platform: "Win32" }, AbortController, MessageChannel, URL, File, crypto, Uint8Array,
        window: { addEventListener(name, fn) { if (name === "keydown") keydown = fn; } },
        icon: "", workerSource: "", Blob, Worker: class {
            postMessage() { this.onmessage({ data: { files: [file] } }); }
            terminate() {}
        },
        document: { querySelectorAll: () => [], body: new Element(), createElement: tag => {
            const node = new Element();
            nodes.push(node);
            return node;
        } },
        definePlugin: p => p, Menu: {}, jsx: (_, props) => props,
        VencordNative: { pluginHelpers: { TypeRStudio: {
            async requestFont(_id, token, name) { fontRequests.push([token, name]); },
            connect() {}, openInStudio(name, bytes) { transfer = { name, bytes }; return name; }, download: () => file.arrayBuffer(), save(name, bytes) { saved = { name, bytes }; return saveOK; }
        } } },

        ChannelStore: { getChannel: id => ({ id }) }, SelectedChannelStore: { getChannelId: () => selected },
        DraftType: { ChannelMessage: 0 }, UploadAttachmentStore: { getUploads: () => uploads },
        UploadHandler: { promptToUpload(files, channel) {
            for (const page of files.slice(0, accepted)) uploads.push({ id: uploads.length, filename: page.name, channel });
        } }
    };
    vm.runInNewContext(code, context);
    const plugin = context.module.exports.default;
    const items = [];
    plugin.contextMenus.message(items, { message: { channel_id: "ici", attachments: [
        { id: "first", filename: file.name, url: "https://cdn.discordapp.com/attachments/test" }
    ] } });
    items[0].action();
    try {
        await nodes.find(n => n.onload).onload();
        const tick = () => new Promise(resolve => setImmediate(resolve));
        const send = async data => { port.postMessage(data); await tick(); await tick(); };
        const sent = [];
        port.onmessage = ({ data }) => sent.push(data);
        await send({ fontRequest: 1, name: null });
        await send({ fontRequest: 2, name: "SegoeUI" });
        assert.deepEqual(fontRequests, [[1, null], [2, "SegoeUI"]]);
        await send({ ready: true, remaining: 0, fontCount: 312 });
        assert.equal(sent.at(-1).source, "first");
        const click = label => nodes.find(n => n.textContent === label).onclick();
        await send({ shortcut: "minimize" });
        const resume = nodes.find(n => n.textContent === "Revenir à TypeR Studio");
        assert.equal(resume.style.display, "block");
        keydown({ code: "KeyM", isTrusted: true, altKey: true, shiftKey: true, preventDefault() {}, stopImmediatePropagation() {} });
        assert.equal(resume.style.display, "none");
        click("Réduire");
        const menu = [];
        plugin.contextMenus.message(menu, { message: { channel_id: "ailleurs", attachments: [
            { id: "second", filename: file.name, url: "https://cdn.discordapp.com/attachments/second" }
        ] } });
        menu.find(item => item.id === "typer-open").action();
        assert.equal(sent.at(-1).source, "first");
        await send({ opened: 1, remaining: 1 });
        await tick();
        await tick();
        assert.equal(sent.at(-1).source, "second");
        await send({ opened: 1, remaining: 2 });
        assert.match(nodes.find(node => node.role === "status").textContent, /312 polices Windows/);
        click("Ajouter au brouillon");
        await send({ file, source: "first" });
        assert.equal(uploads.length, 0);
        selected = "ici";
        click("Ajouter au brouillon");
        await send({ file, source: "first" });
        assert.deepEqual(uploads, [{ id: 0, filename: "page.psd", channel: { id: "ici" } }]);
        assert.equal(sent.at(-1).saved, false);
        saveOK = false;
        click("Enregistrer sous…");
        await send({ file, source: "first" });
        assert.equal(sent.at(-1).saved, false);
        saveOK = true;
        click("Enregistrer sous…");
        await send({ file, source: "first" });
        assert.deepEqual(saved, { name: file.name, bytes: psd });
        assert.equal(sent.at(-1).saved, true);
        resume.onclick();
        click("Ouvrir dans Studio");
        await send({ file, source: "first" });
        assert.deepEqual(transfer, { name: file.name, bytes: psd });
        assert.equal(sent.at(-1).saved, true);
        assert.equal(resume.style.display, "block");
        const archives = [];
        plugin.contextMenus.message(archives, { message: { channel_id: "ici", attachments: [
            { id: "archive", filename: "pages.zip", url: "https://cdn.discordapp.com/attachments/zip" }
        ] } });
        archives.find(item => item.id === "typer-open").action();
        await tick();
        await tick();
        assert.equal(sent.at(-1).archive, true);
        const batchButton = nodes.find(node => node.textContent === "Joindre les pages modifiées");
        await send({ opened: 2, remaining: 3, active: { name: "page.psd", source: "archive" } });
        assert.equal(batchButton.hidden, false);
        await send({ active: { name: "page.psd", source: "first" } });
        assert.equal(batchButton.hidden, true);
        await send({ active: { name: "page.psd", source: "archive" } });
        batchButton.onclick();
        await tick();
        assert.equal(sent.at(-1).export, "batch");
        const batch = [file, new File([psd], "second.psb")];
        await send({ batch, source: "archive" });
        assert.deepEqual(uploads.slice(1).map(u => u.filename), ["page.psd", "second.psb"]);
        assert.equal(sent.at(-1).saved, false);
        resume.onclick();
        accepted = 1;
        await send({ shortcut: "batch" });
        await send({ batch, source: "archive" });
        assert.equal(resume.style.display, "none");
        assert.match(nodes.find(node => node.role === "status").textContent, /1\/2/);
    } finally { plugin.stop(); }
});

test("styles du bureau, dossiers, changements et préférences du mode rapide", async () => {
    const source = readFileSync("typeRStudio.desktop/bridge.js", "utf8");
    const localStorage = new Map();
    localStorage.getItem = key => localStorage.get(key) ?? null;
    localStorage.setItem = (key, value) => localStorage.set(key, value);
    let reloads = 0;
    let storage = { styles: [{ id: "local" }], tabs: [{ text: "local" }] };
    let connect;
    const window = {
        addEventListener(name, fn) { if (name === "message") connect = fn; },
        removeEventListener() {},
        TypeRPhotoshop: { app: { docs: [] } },
        TypeRApp: { booted: true, closePanel() {}, startPanel() {}, isEditing: () => false },
        TypeRKit: {
            activeStoragePath: () => "/typer/storage",
            read: () => JSON.stringify(storage),
            freshStorage: () => ({ notFirstTime: true }),
            keep(_, text) { storage = JSON.parse(text); return true; }
        }
    };
    const parent = {};
    const location = { hash: "#test", reload() { reloads++; } };
    const document = { getElementById: () => null };
    const run = vm.runInNewContext(source, { window, document, parent, location, localStorage });
    const data = {
        source: "Studio", settings: { styleSizeStep: 4 },
        styles: [{ id: "s", folder: "f", name: "Test" }],
        folders: [{ id: "f", parentId: null }], openFolders: ["f"], currentStyleId: "s"
    };
    const desktop = { profile: data, preferences: { "typer.web.settings": '{"wheel":"zoom","wheelSpeed":"fast"}' } };
    assert.equal(run(desktop), false);
    assert.equal(localStorage.get("typer.web.settings"), desktop.preferences["typer.web.settings"]);
    assert.equal(JSON.parse(localStorage.get("typer.web.feedback")).off, true);
    for (const name of ["Test", "Renommé"]) {
        data.styles[0].name = name;
        assert.equal(run(desktop), true);
        const info = await new Promise(resolve => connect({ source: parent, data: "#test", ports: [{ postMessage: resolve }] }));
        assert.equal(info.count, 1);
        assert.equal(info.source, "Studio");
        assert.equal(storage.styleSizeStep, 4);
        assert.equal(storage.styles.length, 2);
        assert.equal(storage.styles[0].name, name);
        assert.equal(storage.styles[0].id, storage.currentStyleId);
        assert.equal(storage.styles[0].folder, storage.folders[0].id);
        assert.equal(storage.styles[1].id, "local");
        assert.equal(storage.tabs[0].text, "local");
    }
    assert.equal(reloads, 1);
});

async function loadNative(platform, mocks) {
    const source = readFileSync("typeRStudio.desktop/native.ts", "utf8").replace(/^import (?!.*"node:).*$/gm, "");
    const { code } = await transform(source, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    vm.runInNewContext(code, {
        module, require: createRequire(import.meta.url), Uint8Array, CspPolicies: {}, process: { platform }, ...mocks
    });
    return module.exports;
}

for (const platform of ["win32", "darwin", "linux"]) test(`polices à la demande et catalogue indisponible (${platform})`, async () => {
    const source = readFileSync("typeRStudio.desktop/bridge.js", "utf8");
    const parent = {};
    const events = new Map();
    const window = {
        addEventListener: (key, fn) => events.set(key, fn),
        removeEventListener: key => events.delete(key),
        dispatchEvent: event => events.get(event.type)(event),
        TypeRPhotoshop: { app: { docs: [] } },
        TypeRApp: { booted: true },
        TypeRFonts: { useInstalled: async () => (await window.queryLocalFonts()).length }
    };
    const id = crypto.randomUUID();
    const location = { hash: "#" + id };
    const document = { getElementById: () => null };
    const localStorage = { getItem() {}, setItem() {} };
    const context = vm.createContext({
        window, document, parent, location, localStorage, Blob, Uint8Array, CustomEvent, atob, setTimeout, clearTimeout
    });
    const frame = {
        url: "https://typer.hayasaku.fr/web/" + location.hash,
        executeJavaScript: code => vm.runInContext(code, context)
    };
    const event = { sender: { mainFrame: { frames: [frame] } } };
    const requests = [];
    let catalog = [{ postscriptName: "ArialMT" }, { postscriptName: "SegoeUI" }];
    const native = await loadNative(platform, {
        bridge: source, app: { getPath: () => dir }, desktopProfile: async () => null,
        async systemFonts(name) {
            requests.push(name);
            return name === null ? catalog : Buffer.from("font").toString("base64");
        }
    });
    async function start() {
        await native.connect(event, id, false);
        return new Promise((resolve, reject) => {
            const port = { postMessage(data) {
                if (data.ready) return resolve(data.fontCount);
                native.requestFont(event, id, data.fontRequest, data.name).catch(reject);
            } };
            events.get("message")({ source: parent, data: location.hash, ports: [port] });
        });
    }
    if (platform === "linux") {
        assert.equal(await start(), undefined);
        await native.requestFont(event, id, 1, null);
        assert.deepEqual(requests, []);
        return;
    }
    assert.equal(await start(), 2);
    const faces = await window.queryLocalFonts({ postscriptNames: ["SegoeUI"] });
    assert.equal(faces.length, 1);
    assert.deepEqual(requests, [null]);
    assert.equal(await (await faces[0].blob()).text(), "font");
    assert.deepEqual(requests, [null, "SegoeUI"]);
    catalog = null;
    assert.equal(await start(), 0);
    frame.detached = true;
    await assert.rejects(native.requestFont(event, id, 3, null), /inaccessible/);
});

test("profil actif de Studio, réglages autorisés et repli Photoshop UXP ou CEP", async () => {
    const appData = join(dir, "profiles");
    const uxp = join(appData, "TypeR", "UXP");
    const cep = join(appData, "Adobe", "CEP", "extensions", "typertools");
    for (const folder of [uxp, cep]) mkdirSync(folder, { recursive: true });
    writeFileSync(join(cep, "storage"), JSON.stringify({ styles: [{ id: "cep" }] }));
    assert.equal((await desktopProfile(appData)).profile.styles[0].id, "cep");
    writeFileSync(join(uxp, "storage_profiles"), JSON.stringify({ activeProfileId: "test" }));
    writeFileSync(join(uxp, "storage_profile_test"), "{");
    writeFileSync(join(uxp, "storage_profile_test.bak"), JSON.stringify({ styles: [{ id: "uxp" }], tabs: [{ text: "private" }] }));
    rmSync(join(cep, "storage"));
    const db = await Database.open(join(appData, "TypeR Studio", "Local Storage", "leveldb"));
    const put = (key, value, utf16 = false) => db.put(Buffer.from("_typer://app\0\x01" + key),
        Buffer.concat([Buffer.from([utf16 ? 0 : 1]), Buffer.from(value, utf16 ? "utf16le" : "latin1")]));
    put("typer.web.settings", '{"wheel":"zoom","zoomSpeed":"fast"}');
    put("typer.web.verticalAlign", "top");
    put("typer-lang", "fr");
    put("typer.web.generative", '{"key":"private"}');
    put("typer.web.activeDocument", "private");
    put("typer.web.storage", '{"styles":[]}');
    const fallback = await desktopProfile(appData);
    assert.equal(fallback.profile.source, "Photoshop");
    assert.equal(fallback.profile.styles[0].id, "uxp");
    assert.deepEqual(fallback.preferences, {
        "typer.web.settings": '{"wheel":"zoom","zoomSpeed":"fast"}',
        "typer.web.verticalAlign": "top", "typer-lang": "fr"
    });
    assert.ok(!JSON.stringify(fallback).includes("private"));
    put("typer.web.file:/typer/storage_profiles", '{"activeProfileId":"p1"}');
    put("typer.web.file:/typer/storage_profile_p1", JSON.stringify({
        styles: [{ id: "s", name: "漫画" }], shortcut: { apply: "A" }, tabs: [{ text: "private" }]
    }), true);
    await db.close();
    const studio = await desktopProfile(appData);
    assert.equal(studio.profile.source, "Studio");
    assert.equal(studio.profile.styles[0].name, "漫画");
    assert.deepEqual(studio.profile.settings, { shortcut: { apply: "A" } });
    assert.ok(!JSON.stringify(studio).includes("private"));
});

test("transfert vers Studio sans écraser un PSD ni la demande de Photoshop", async () => {
    const request = join(dir, "appData", "TypeR", "Studio", "open.json");
    const folder = join(dir, "downloads", "TypeR Studio");
    const links = [];
    let installed = true;
    let launch = true;
    const native = await loadNative(process.platform, {
        app: { getPath: key => join(dir, key), getApplicationNameForProtocol: () => installed ? "TypeR Studio" : "" },
        shell: { openExternal(link) { if (!launch) throw Error(); links.push(link); } }
    });
    const send = name => native.openInStudio(null, name, psd);
    await assert.rejects(send("../x.psd"), /invalide/);
    await assert.rejects(send("x.png"), /invalide/);
    installed = false;
    await assert.rejects(send("x.psd"), /Installe/);
    installed = true;
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "page.psd"), "original");
    assert.equal(await send("page.psd"), "page (2).psd");
    assert.deepEqual(links, ["typer-studio://open"]);
    const data = JSON.parse(readFileSync(request));
    assert.equal(data.from, "TypeR");
    assert.equal(data.version, 1);
    assert.deepEqual(data.files, [join(folder, "page (2).psd")]);
    assert.deepEqual(new Uint8Array(readFileSync(data.files[0])), psd);
    assert.equal(readFileSync(join(folder, "page.psd"), "utf8"), "original");
    await assert.rejects(send("other.psb"), /déjà/);
    assert.deepEqual(JSON.parse(readFileSync(request)), data);
    rmSync(request);
    launch = false;
    await assert.rejects(send("other.psb"), /Copie enregistrée/);
    assert.throws(() => readFileSync(request), { code: "ENOENT" });
});
