// SPDX-License-Identifier: GPL-3.0-or-later
import { CspPolicies } from "@main/csp";
import { app, dialog, IpcMainInvokeEvent, shell } from "electron";
import bridge from "file://bridge.js";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { systemFonts } from "./systemFonts";
import { desktopProfile } from "./styles.js";

CspPolicies["https://typer.hayasaku.fr/web/"] = ["frame-src"];
const canReadFonts = process.platform === "darwin" || process.platform === "win32";

function editorFrame(event: IpcMainInvokeEvent, id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Session invalide.");
    const frame = event.sender.mainFrame.frames.find(f => f.url === "https://typer.hayasaku.fr/web/#" + id);
    if (!frame || frame.detached) throw Error("TypeR Studio est inaccessible.");
    return frame;
}

export async function connect(event: IpcMainInvokeEvent, id: string, initialize: boolean) {
    const frame = editorFrame(event, id);
    const desktop = await desktopProfile(app.getPath("appData")).catch(() => null);
    if (editorFrame(event, id) !== frame) throw Error("Session fermée.");
    return frame.executeJavaScript(`(${bridge})(${JSON.stringify(desktop)}, ${!!initialize}, ${canReadFonts})`);
}

export async function requestFont(event: IpcMainInvokeEvent, id: string, token: number, name: string | null) {
    if (!canReadFonts || !Number.isSafeInteger(token)
        || (name !== null && (typeof name !== "string" || !name || name.length > 255))) return;
    const frame = editorFrame(event, id);
    const result = await systemFonts(name).catch(() => null);
    // Send the catalog and font bytes directly to the requesting editor, never to the chat.
    if (editorFrame(event, id) !== frame) return;
    await frame.executeJavaScript(`window.dispatchEvent(new CustomEvent("typer-font-${token}", {detail:${JSON.stringify(result)}}))`);
}

function validate(name: string, bytes: Uint8Array) {
    if (!/^[^/\\:\x00-\x1f]+\.ps[db]$/i.test(name) || !(bytes instanceof Uint8Array))
        throw Error("Document invalide.");
}

export async function save(_: IpcMainInvokeEvent, name: string, bytes: Uint8Array) {
    validate(name, bytes);
    const { filePath, canceled } = await dialog.showSaveDialog({
        defaultPath: name,
        filters: [{ name: "Photoshop", extensions: [name.slice(-3).toLowerCase()] }]
    });
    if (canceled || !filePath) return false;
    await writeFile(filePath, bytes);
    return true;
}

// Keep a real file for Studio's Save and Recent Files, even after Discord quits.
export async function openInStudio(_: IpcMainInvokeEvent, name: string, bytes: Uint8Array) {
    validate(name, bytes);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== "8BPS") throw Error("PSD ou PSB invalide.");
    const link = "typer-studio://open";
    if (!app.getApplicationNameForProtocol(link))
        throw Error("Installe TypeR Studio et lance-le une première fois, puis réessaie.");
    const folder = join(app.getPath("downloads"), "TypeR Studio");
    const exchange = join(app.getPath("appData"), "TypeR", "Studio");
    const request = join(exchange, "open.json");
    await mkdir(folder, { recursive: true });
    await mkdir(exchange, { recursive: true });
    // The Photoshop plugin shares this inbox. Studio expires requests after five minutes.
    const existing = await stat(request).catch(() => null);
    if (existing) {
        if (Date.now() - existing.mtimeMs < 300000) throw Error("Studio traite déjà une demande d’ouverture. Réessaie dans un instant.");
        await unlink(request);
    }
    const base = name.slice(0, -4).replace(/[<>"|?*]/g, "_").replace(/^\.+/, "_");
    let file = name;
    for (let i = 1; ; i++) {
        file = base + (i === 1 ? "" : ` (${i})`) + name.slice(-4);
        try {
            await writeFile(join(folder, file), bytes, { flag: "wx" });
            break;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
    }
    const text = JSON.stringify({ from: "TypeR", version: 1, sent: Date.now(), files: [join(folder, file)] });
    try {
        await writeFile(request, text, { flag: "wx" });
        await shell.openExternal(link);
    } catch {
        if (await readFile(request, "utf8").catch(() => "") === text) await unlink(request).catch(() => {});
        throw Error(`Ouverture impossible. Copie enregistrée dans Téléchargements/TypeR Studio/${file}.`);
    }
    return file;
}

export async function download(_: IpcMainInvokeEvent, address: string) {
    const url = new URL(address);
    if (!["https://cdn.discordapp.com", "https://media.discordapp.net"].includes(url.origin)
        || !/^\/attachments\/\d+\/\d+\/[^/]+\.(ps[db]|rar|zip)$/i.test(url.pathname))
        throw Error("Adresse de pièce jointe inconnue.");
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw Error("Téléchargement impossible. Actualise le message dans Discord.");
    const size = Number(response.headers.get("content-length"));
    if (!size || size > 512 * 1024 ** 2) throw Error("Taille de la pièce jointe inconnue ou supérieure à 512 Mio.");
    return response.arrayBuffer();
}
