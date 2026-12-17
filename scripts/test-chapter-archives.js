// Run with node scripts/test-chapter-archives.js. Uses zip/unzip and, when
// installed, rar/unrar to check both directions with independent codecs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");
const { boot } = require("./whats-new-demos/harness");
process.env.PORT ||= "0";

async function test() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "typer-archives-"));
  const { browser, server, page } = await boot({ profile: "archives-" + Date.now(), dpr: 1 });
  try {
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = 240;
      canvas.getContext("2d").fillRect(0, 0, 300, 240);
      return canvas.toDataURL().split(",")[1];
    });
    fs.mkdirSync(path.join(cwd, "pages"));
    for (const n of [10, 2]) fs.writeFileSync(path.join(cwd, "pages", n + ".png"), Buffer.from(png, "base64"));
    fs.writeFileSync(path.join(cwd, "pages", "notes.txt"), "à conserver\n".repeat(300));
    const formats = ["zip"];
    execFileSync("zip", ["-qr", "chapter.zip", "pages"], { cwd });
    if (!spawnSync("rar").error && !spawnSync("unrar").error) {
      fs.writeFileSync(path.join(cwd, "comment"), "Keep this comment");
      execFileSync("rar", ["a", "-idq", "-zcomment", "chapter.rar", "pages"], { cwd });
      execFileSync("rar", ["a", "-idq", "-s", "solid.rar", "pages"], { cwd });
      formats.push("rar", "solid");
    }
    for (const format of formats) {
      const rar = format !== "zip";
      const name = format === "solid" ? "solid.rar" : "chapter." + format;
      const data = fs.readFileSync(path.join(cwd, name)).toString("base64");
      const result = await page.evaluate(async ({ data, name, drop }) => {
        const { app, ops } = TypeRPhotoshop;
        const folder = await navigator.storage.getDirectory();
        const handle = await folder.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        await writer.write(Uint8Array.from(atob(data), c => c.charCodeAt(0)));
        await writer.close();
        const file = await handle.getFile();
        if (drop) {
          const transfer = new DataTransfer();
          transfer.items.add(file);
          const original = DataTransferItem.prototype.getAsFileSystemHandle;
          DataTransferItem.prototype.getAsFileSystemHandle = async () => handle;
          window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, cancelable: true }));
          DataTransferItem.prototype.getAsFileSystemHandle = original;
          for (let i = 0; i < 200 && !app.doc; i++) await new Promise(resolve => setTimeout(resolve, 25));
        } else await TypeRApp.openChapter([{ file, handle }]);
        if (app.doc?.name !== "2.png") throw new Error("Missing first page " + app.doc?.name);
        const first = app.doc;
        ops.newText(120, 100, "First");
        if (!await TypeRApp.save(first)) throw new Error("Archive save failed");
        await TypeRApp.goToPage(1);
        const second = app.doc;
        if (second.name !== "10.png") throw new Error("Missing second page");
        ops.newText(120, 120, "Second");
        await TypeRApp.goToPage(0);
        for (let i = 0; i < 200 && TypeRApp.saving(second); i++) await new Promise(resolve => setTimeout(resolve, 25));
        if (second.name !== "10.psd") throw new Error("Page switch did not save " + second.name);
        for (const doc of app.docs.slice()) ops.closeDoc(doc);
        TypeRApp.setPages(null);
        await TypeRApp.openFiles([{ file: await handle.getFile(), handle }]);
        const pages = TypeRApp.chapter().pages.map(page => page.name);
        const text = () => app.doc.state.layers.find(layer => layer.kind === "text")?.params.layerText.textKey;
        const firstText = text();
        ops.newText(100, 150, "Updated");
        if (!await TypeRApp.save()) throw new Error("Update failed");
        await TypeRApp.goToPage(1);
        const secondText = text();
        await TypeRApp.goToPage(0);
        const count = app.doc.state.layers.filter(layer => layer.kind === "text").length;
        const contents = await (await handle.getFile()).arrayBuffer();
        const external = await handle.createWritable();
        await external.write("external edit");
        await external.close();
        ops.newText(30, 50, "Do not overwrite");
        const saved = await TypeRApp.save();
        const protectedFile = !saved && TypeRPhotoshop.isDirty(app.doc) && await (await handle.getFile()).text() === "external edit";
        for (const doc of app.docs.slice()) ops.closeDoc(doc);
        TypeRApp.setPages(null);
        return { pages, firstText, secondText, count, protectedFile, contents: btoa(String.fromCharCode(...new Uint8Array(contents))) };
      }, { name, data, drop: !rar });
      const { contents, ...actual } = result;
      assert.deepEqual(actual, { pages: ["2.psd", "10.psd"], firstText: "First", secondText: "Second", count: 2, protectedFile: true });
      fs.writeFileSync(path.join(cwd, name), Buffer.from(contents, "base64"));
      const tool = rar ? "unrar" : "unzip";
      execFileSync(tool, rar ? ["t", "-idq", name] : ["-t", name], { cwd });
      for (const file of ["notes.txt", "2.png", "10.png"]) {
        const member = "pages/" + file;
        assert.deepEqual(execFileSync(tool, rar ? ["p", "-inul", name, member] : ["-p", name, member], { cwd }), fs.readFileSync(path.join(cwd, member)));
      }
      if (format === "rar") assert.match(execFileSync("unrar", ["l", name], { cwd, encoding: "utf8" }), /Keep this comment/);
      console.log(format, "OK");
    }

    // A failed write must not become the starting point of the next save.
    assert.deepEqual(await page.evaluate(async () => {
      const file = new File([await TypeRKit.writeArchive(["a", "b", "c"].map(name => ({ name: name + ".png", data: new Uint8Array([1]) })))], "test.zip");
      let current = file;
      let fail = true;
      const target = {
        getFile: async () => current,
        createWritable: async () => ({
          write: async blob => {
            if (fail) throw new Error("write failed");
            current = new File([blob], file.name);
          },
          close: async () => {},
        }),
      };
      const { entries, archive } = await TypeRChapterArchive.open(file, target, /\.png$/);
      const put = (i, name) => archive.save(entries[i].handle, name + ".psd", new Blob([name]));
      if (await put(0, "a").then(() => true, () => false)) throw new Error("ignored write failure");
      fail = false;
      await Promise.all([put(1, "b"), put(2, "c")]);
      return TypeRKit.zipEntries(await current.arrayBuffer()).entries.map(e => e.name);
    }), ["a.png", "b.png", "c.png", "b.psd", "c.psd"]);
    console.log("Concurrent saves and failed write OK");

    // One page, selected from the standard picker. Restart with an unsaved
    // change, save back into its original archive, then open a read-only copy.
    await page.evaluate(async (png) => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle("single.zip", { create: true });
      const writer = await handle.createWritable();
      await writer.write(await TypeRKit.writeArchive([{ name: "été/3.png", data: Uint8Array.from(atob(png), c => c.charCodeAt(0)) }]));
      await writer.close();
      window.showOpenFilePicker = async ({ types }) => {
        if (!types[0].accept["application/vnd.rar"] || !types[0].accept["application/zip"]) throw new Error("picker filters");
        return [handle];
      };
      await TypeRApp.openDialog();
      TypeRPhotoshop.ops.newText(90, 90, "Restored");
      TypeRSession.flush();
    }, png);
    await page.waitForFunction(() => TypeRSession.isKept(TypeRPhotoshop.app.doc));
    await page.waitForTimeout(400);
    await page.reload();
    await page.waitForFunction(() => window.TypeRApp?.booted && !TypeRApp.pagesComing());
    assert.deepEqual(await page.evaluate(async () => {
      const { app, ops } = TypeRPhotoshop;
      const name = app.doc?.handle?.archive?.name;
      if (!name || !await TypeRApp.save()) throw new Error("Failed to restore archive");
      const file = await app.doc.handle.archive.target.getFile();
      const names = TypeRKit.zipEntries(await file.arrayBuffer()).entries.map(e => e.name);
      ops.closeDoc(app.doc);
      await TypeRApp.openFiles([file]);
      ops.newText(90, 150, "Copy");
      let downloaded;
      HTMLAnchorElement.prototype.click = function () { downloaded = this; };
      if (!await TypeRApp.save()) throw new Error("Read-only copy failed");
      const copy = TypeRKit.zipEntries(await (await fetch(downloaded.href)).arrayBuffer());
      const member = copy.entries.find(e => e.name.endsWith(".psd"));
      const updated = await TypeRPSD.read(await copy.read(member), member.name);
      return { name, names, downloaded: downloaded.download, texts: updated.layers.filter(layer => layer.kind === "text").length };
    }), { name: "single.zip", names: ["été/3.png", "été/3.psd"], downloaded: "single.zip", texts: 2 });
    console.log("Picker, restart and read-only download OK");
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
