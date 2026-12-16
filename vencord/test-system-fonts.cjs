// Run with the desktop Electron binary. Use an isolated profile, never Discord's session.
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { transformSync } = require("esbuild");
const { runInNewContext } = require("node:vm");
const dir = mkdtempSync(join(tmpdir(), "typer-fonts-"));
app.setPath("userData", dir);
app.on("quit", () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

app.whenReady().then(async () => {
    const source = readFileSync(join(__dirname, "typeRStudio.desktop/systemFonts.ts"), "utf8");
    const { code } = transformSync(source, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    runInNewContext(code, { module, require, Response, clearTimeout, setTimeout, Buffer });
    const { systemFonts } = module.exports;
    const faces = await systemFonts(null);
    const preferred = process.platform === "win32" ? "SegoeUI" : "CCWildWordsRoman";
    const sample = faces.find(f => f.postscriptName === preferred) || faces.find(f => f.postscriptName === "ArialMT");
    assert.ok(sample);
    const [data, invalid] = await Promise.all([systemFonts(sample.postscriptName), systemFonts(__filename)]);
    assert.equal(invalid, null);
    assert.ok(Buffer.from(data, "base64").length > 1024);
    assert.ok(BrowserWindow.getAllWindows().every(window => !window.isVisible()));
    console.log("OK ·", process.platform, faces.length, "polices,", sample.postscriptName, "lisible, chemin refusé");
}).catch(error => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => app.exit(process.exitCode || 0));
