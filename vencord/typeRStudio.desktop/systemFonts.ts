// SPDX-License-Identifier: GPL-3.0-or-later
import { BrowserWindow, session } from "electron";

// Discord denies Local Font Access in embedded pages. Use Chromium's font API
// in a sandboxed, local-only document, without changing Discord's permissions.
let reader: BrowserWindow | undefined;
let loading: Promise<void>;
let idle: ReturnType<typeof setTimeout>;
let requests = 0;

export async function systemFonts(name: string | null) {
    if (!reader || reader.isDestroyed()) {
        const local = session.fromPartition("typer-studio-fonts");
        const url = "https://typer-fonts.invalid/";
        if (!local.protocol.isProtocolHandled("https")) {
            local.protocol.handle("https", request => request.url === url
                ? new Response("<!doctype html>", { headers: { "Content-Type": "text/html", "Content-Security-Policy": "default-src 'none'" } })
                : Response.error());
        }
        reader = new BrowserWindow({
            show: false, skipTaskbar: true, width: 1, height: 1,
            webPreferences: { session: local, sandbox: true, contextIsolation: true, nodeIntegration: false }
        });
        loading = reader.loadURL(url);
    }
    const page = reader.webContents;
    clearTimeout(idle);
    requests++;
    try {
        await loading;
        if (name === null) {
            return await page.executeJavaScript(`queryLocalFonts().then(fonts =>
                fonts.map(({postscriptName, fullName, family, style}) => ({postscriptName, fullName, family, style})))`);
        }
        // Only a PostScript name can be requested, never a file path.
        const bytes = await page.executeJavaScript(`(async name => {
            const [face] = await queryLocalFonts({postscriptNames: [name]});
            if (face?.postscriptName !== name) return null;
            const blob = await face.blob();
            return blob.size <= 64 * 1024 * 1024 ? blob.arrayBuffer() : null;
        })(${JSON.stringify(name)})`);
        return bytes && Buffer.from(bytes).toString("base64");
    } finally {
        if (!--requests) idle = setTimeout(() => {
            if (reader && !reader.isDestroyed()) reader.destroy();
            reader = undefined;
        }, 30000);
    }
}
