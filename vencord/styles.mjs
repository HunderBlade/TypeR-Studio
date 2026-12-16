// SPDX-License-Identifier: GPL-3.0-or-later
import { Database } from "@jsprismarine/leveldb";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

// Only editing preferences. Never copy the session, scripts, AI keys or file history.
const editorKeys = [
    "settings", "shortcuts", "toolbar", "layout", "theme", "textTool", "favoriteFonts",
    "verticalAlign", "characterOpen", "layerThumbs", "fontbarClosed", "swatches", "swatches.view",
    "styles.view", "paint", "wand", "selectionModes", "quickSelect", "retouch", "patch",
    "pen", "recentGradients", "gradients", "fxDefaults", "breaks", "autoAlign"
].map(key => "typer.web." + key).concat("typer-lang");
const panelKeys = [
    "shortcut", "numpadStyleShortcuts", "textScale", "textSizeIncrement", "styleSizeStep",
    "showQuickStyleSize", "pastePointText", "ignoreLinePrefixes", "ignoreTags", "pasteStroke",
    "resizeTextBoxOnCenter", "internalPadding", "interpretMarkdown", "direction", "readingOrder",
    "multiBubbleMode", "doubleBubbleMode", "autoCenterMode", "splitMergedBubbles", "smartPaste",
    "pasteOnClick", "smartPasteAutoClean", "smartPasteDistribute", "smartPasteMinScale",
    "smartPasteHyphenation", "inlineTextShapeR", "textShapeRBubbleAware", "dehyphenateTextShapeR",
    "preserveTextShapeRSpaces", "textShapeRTuning", "uiLayout", "bottomHeight", "language"
];

function profileFile(registry) {
    const id = registry?.activeProfileId || "default";
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id)) return null;
    return id === "default" ? "storage" : "storage_profile_" + id;
}

function panel(storage, source) {
    if (!Array.isArray(storage?.styles)) return null;
    const { styles, folders = [], currentStyleId, defaultStyleId, openFolders = [] } = storage;
    const settings = Object.fromEntries(panelKeys.filter(key => Object.hasOwn(storage, key)).map(key => [key, storage[key]]));
    return { source, styles, folders, currentStyleId, defaultStyleId, openFolders, settings };
}

async function studioProfile(appData) {
    const db = await Database.open(join(appData, "TypeR Studio", "Local Storage", "leveldb"), { readOnly: true });
    try {
        // Chromium stores ASCII keys as Latin-1 (1), and values as Latin-1 or UTF-16LE (0).
        function read(key) {
            const bytes = db.get(Buffer.from("_typer://app\0\x01" + key));
            if (!bytes || (bytes[0] !== 0 && bytes[0] !== 1)) return null;
            return bytes.subarray(1).toString(bytes[0] ? "latin1" : "utf16le");
        }
        const preferences = {};
        for (const key of editorKeys) {
            const value = read(key);
            if (value !== null) preferences[key] = value;
        }
        let profile = null;
        try {
            const file = profileFile(JSON.parse(read("typer.web.file:/typer/storage_profiles")));
            if (file) profile = panel(JSON.parse(read(file === "storage" ? "typer.web.storage" : "typer.web.file:/typer/" + file)), "Studio");
        } catch { /* A damaged profile doesn't prevent importing the editor preferences. */ }
        return { preferences, profile };
    } finally {
        await db.close();
    }
}

async function pluginFile(folder, name) {
    for (const suffix of ["", ".bak"]) {
        try {
            const path = join(folder, name + suffix);
            const { size, mtimeMs } = await stat(path);
            if (!size || size > 50 * 1024 ** 2) continue;
            const data = JSON.parse(await readFile(path, "utf8"));
            if (data && typeof data === "object" && !Array.isArray(data)) return { data, mtimeMs };
        } catch { /* Try the plugin's last good copy. */ }
    }
}

async function photoshopProfile(appData) {
    const cep = ["Adobe", "CEP", "extensions", "typertools"];
    const folders = [join(appData, "TypeR", "UXP"), join(appData, ...cep)];
    if (process.platform === "darwin") folders.push(join("/Library/Application Support", ...cep));
    if (process.platform === "win32") {
        for (const dir of [process.env["CommonProgramFiles(x86)"], process.env.CommonProgramFiles])
            if (dir) folders.push(join(dir, ...cep));
    }
    let best;
    for (const folder of folders) {
        const registry = await pluginFile(folder, "storage_profiles");
        const file = profileFile(registry?.data);
        if (!file) continue;
        const storage = await pluginFile(folder, file);
        if (!storage?.data.styles?.length || !Array.isArray(storage.data.styles)) continue;
        const modified = Math.max(storage.mtimeMs, registry?.mtimeMs || 0);
        if (!best || modified > best.modified) best = { modified, storage: storage.data };
    }
    return panel(best?.storage, "Photoshop");
}

export async function desktopProfile(appData) {
    const { preferences, profile } = await studioProfile(appData).catch(() => ({}));
    const selected = profile?.styles.length ? profile : await photoshopProfile(appData) || profile;
    return { preferences, profile: selected };
}
