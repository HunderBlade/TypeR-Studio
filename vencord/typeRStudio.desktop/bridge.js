// SPDX-License-Identifier: GPL-3.0-or-later
// Runs only in the Studio frame. The parent initiates each export.
((desktop, initialize = true, canReadFonts = false) => {
    const profile = desktop?.profile;
    // These keys belong to the Studio frame in Discord's storage partition.
    const flags = {
        "typer.web.onboarding": "done",
        "typer.web.betaNotice": "1",
        "typer.web.whatsNew.off": "1",
        "typer.web.flowOffered": "1"
    };
    let setup = false;
    // Studio reads these at startup. Reload at most once, even if it normalizes a value.
    if (initialize) {
        for (const [key, value] of Object.entries({ ...flags, ...desktop?.preferences })) {
            if (localStorage.getItem(key) === value) continue;
            try {
                localStorage.setItem(key, value);
                setup = true;
            } catch { /* Leave the local preference intact if storage is full. */ }
        }
    }
    const feedback = "typer.web.feedback";
    let state;
    try { state = JSON.parse(localStorage.getItem(feedback)); } catch {}
    localStorage.setItem(feedback, JSON.stringify({ ...state, off: true, welcome: "skip" }));
    // On the first visit Studio can already be waiting in its setup assistant.
    if (setup) {
        location.reload();
        return false;
    }

    async function syncStyles(studio) {
        if (!profile) return null;
        const kit = window.TypeRKit;
        const path = kit.activeStoragePath();
        const storage = JSON.parse(kit.read(path) || "null") || kit.freshStorage(false);
        const prefix = "discord-studio-";
        const id = key => key ? prefix + key : null;
        const local = key => !String(key).startsWith(prefix);
        const styles = profile.styles.map(style => ({ ...style, id: id(style.id), folder: id(style.folder) }));
        const folders = profile.folders.map(folder => ({ ...folder, id: id(folder.id), parentId: id(folder.parentId) }));
        const next = {
            ...storage,
            ...profile.settings,
            ...kit.freshStorage(false),
            styles: [...styles, ...(storage.styles || []).filter(style => local(style.id))],
            folders: [...folders, ...(storage.folders || []).filter(folder => local(folder.id))],
            openFolders: [...profile.openFolders.map(id), ...(storage.openFolders || []).filter(local)]
        };
        next.currentStyleId = id(profile.currentStyleId) || next.styles[0]?.id || null;
        if (profile.defaultStyleId || !local(storage.defaultStyleId)) next.defaultStyleId = id(profile.defaultStyleId);
        const text = JSON.stringify(next);
        if (text !== JSON.stringify(storage)) {
            await studio.closePanel();
            try {
                if (!await kit.keep(path, text)) throw Error("Stockage indisponible");
            } finally {
                studio.startPanel();
            }
        }
        return styles.length;
    }

    async function installFonts(port) {
        const fonts = window.TypeRFonts;
        if (!canReadFonts || !fonts) return;
        let sequence = 0;
        function request(name) {
            return new Promise((resolve, reject) => {
                const fontRequest = ++sequence;
                const event = "typer-font-" + fontRequest;
                const finish = ({ detail }) => {
                    clearTimeout(timeout);
                    window.removeEventListener(event, finish);
                    if (detail) resolve(detail);
                    else reject(Error("Police indisponible"));
                };
                const timeout = setTimeout(() => finish({}), 5000);
                window.addEventListener(event, finish);
                port.postMessage({ fontRequest, name });
            });
        }
        // Keep Studio's normal matching, font menu and Reload Fonts command.
        // Only fetch a face when the editor asks for its glyphs or metrics.
        let catalog;
        window.queryLocalFonts = async ({ postscriptNames } = {}) => {
            if (!postscriptNames || !catalog) catalog = await request(null);
            return catalog.filter(face => !postscriptNames || postscriptNames.includes(face.postscriptName))
                .map(face => ({
                    ...face,
                    blob: async () => {
                        const base64 = await request(face.postscriptName);
                        const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64)
                            : Uint8Array.from(atob(base64), c => c.charCodeAt(0));
                        return new Blob([bytes]);
                    }
                }));
        };
        return fonts.useInstalled();
    }

    function connect(event) {
        if (event.source !== parent || event.data !== location.hash || !event.ports.length) return;
        window.removeEventListener("message", connect);
        const [port] = event.ports;
        const studio = window.TypeRApp;
        const ps = window.TypeRPhotoshop;
        const { app } = ps;
        const busy = doc => ps.isDirty(doc) || studio.saving?.(doc) || doc.liveTransform;
        // A recovered page keeps its file stamp, even when two channels use the same name.
        const sources = new WeakMap();
        const sourceKey = "typer.discord.sources";
        const keyOf = doc => JSON.stringify([doc.name, doc.stamp]);
        function rememberSources() {
            const rows = app.docs.filter(doc => sources.has(doc)).map(doc => [keyOf(doc), sources.get(doc)]);
            try { localStorage.setItem(sourceKey, JSON.stringify(rows)); } catch {}
        }
        let writing;
        const step = doc => doc.history[doc.historyIndex].id;
        const active = () => ({ name: app.doc?.name, source: sources.get(app.doc)?.id });
        async function open(files, source, archive) {
            if (studio.actions?.modalOpen()) throw Error("Ferme la boîte de dialogue de Studio avant de changer de document.");
            if (studio.isEditing()) studio.endEdit();
            const before = new Set(app.docs);
            const kept = app.docs.filter(doc => sources.get(doc)?.id === source && busy(doc));
            const incoming = files.filter(file => !kept.some(doc => doc.name === file.name));
            if (incoming.length) await studio.openFiles(incoming);
            const added = app.docs.filter(doc => !before.has(doc) && incoming.some(file =>
                file.name === doc.name && ps.ops.fileStamp(file) === doc.stamp));
            for (const doc of added) sources.set(doc, { id: source, archive, original: step(doc) });
            if (!added.length && kept.length) studio.switchDoc(kept[0]);
            // Only retire the previous batch once a replacement is actually available.
            if (added.length || kept.length) {
                for (const doc of before) {
                    if (app.docs.includes(doc) && doc !== app.doc && !busy(doc)) await studio.closeDoc(doc);
                }
                rememberSources();
            }
            return added.length + kept.length;
        }
        async function copy(doc) {
            if (!app.docs.includes(doc) || !/\.ps[db]$/i.test(doc.name)) throw Error("Sélectionne un onglet PSD ou PSB.");
            if (doc.liveTransform) throw Error("Valide la transformation avant l’export.");
            const name = doc.name;
            const bytes = await window.TypeRPSD.write(doc, name);
            return new File([bytes], name, { type: "image/vnd.adobe.photoshop" });
        }
        async function exportPages(batch) {
            if (studio.actions?.modalOpen()) throw Error("Ferme la boîte de dialogue de Studio avant l’export.");
            if (studio.isEditing()) studio.endEdit();
            const doc = app.doc;
            if (!doc) throw Error("Sélectionne un onglet PSD ou PSB.");
            ps.ops.sealHistory?.();
            const source = sources.get(doc);
            if (!batch) {
                const id = step(doc);
                const file = await copy(doc);
                writing = { doc, id };
                port.postMessage({ source: source?.id, file });
                return;
            }
            if (!source?.archive) throw Error("Sélectionne une page du ZIP ou du RAR.");
            // Compare with the attachment, even for a page saved to disk in the meantime.
            const pages = app.docs.filter(page => {
                const ref = sources.get(page);
                return ref?.id === source.id && step(page) !== ref.original;
            });
            if (!pages.length) throw Error("Aucune page modifiée dans cette archive.");
            const files = [];
            for (const page of pages) {
                port.postMessage({ progress: files.length + 1, total: pages.length });
                files.push(await copy(page));
            }
            port.postMessage({ source: source.id, batch: files });
        }

        // Hide the docks without changing the saved layout, including floating panels.
        const compactKey = "typer.discord.compact";
        let compact = localStorage.getItem(compactKey) === "1";
        let sheet;
        function applyCompact() {
            if (compact && !sheet) {
                sheet = document.createElement("style");
                sheet.textContent = `
                    #work.is-custom > :is(.dock, .ws-part, .pane) { display:none !important }
                    #work.is-custom > .docs {
                        inset:0 !important; width:auto !important; height:auto !important;
                    }
                    #work.is-custom:has(> #tools[data-place="left"]:not([hidden])) > .docs { left:42px !important }
                    #work.is-custom:has(> #tools[data-place="right"]:not([hidden])) > .docs { right:42px !important }
                    #work.is-custom:has(> #tools[data-place="top"]:not([hidden])) > .docs { top:42px !important }
                    #work.is-custom:has(> #tools[data-place="bottom"]:not([hidden])) > .docs { bottom:42px !important }
                `;
                document.head.append(sheet);
            }
            if (sheet) sheet.disabled = !compact;
        }
        let opening = false;
        port.onmessage = async ({ data }) => {
            try {
                if (data.files) {
                    opening = true;
                    try {
                        const opened = await open(data.files, data.source, data.archive);
                        port.postMessage({ opened, remaining: app.docs.length, active: active() });
                    } finally { opening = false; }
                } else if (data.toggleCompact) {
                    compact = !compact;
                    applyCompact();
                    try { localStorage.setItem(compactKey, compact ? "1" : "0"); } catch {}
                    port.postMessage({ compact });
                } else if (typeof data.saved === "boolean") {
                    if (data.saved && writing && app.docs.includes(writing.doc)) {
                        ps.ops.markSaved(writing.doc, writing.id);
                        window.TypeRSession?.flush();
                    }
                    writing = null;
                } else if (data.checkClose) {
                    port.postMessage({ dirty: studio.isEditing() || app.docs.some(busy) });
                } else if (data.export) {
                    await exportPages(data.export === "batch");
                }
            } catch (error) {
                port.postMessage({ error: error.message || String(error) });
            }
        };
        const ready = async () => {
            await studio.pagesComing?.()?.catch(() => {});
            try {
                const restored = new Map(JSON.parse(localStorage.getItem(sourceKey)));
                for (const doc of app.docs) {
                    const source = restored.get(keyOf(doc));
                    if (source) sources.set(doc, typeof source === "string" ? { id: source } : source);
                }
            } catch {}
            const [count, fontCount] = await Promise.all([
                syncStyles(studio).catch(() => null),
                installFonts(port).catch(() => 0)
            ]);
            applyCompact();
            ps.on?.(type => {
                if (!opening && type === "document") port.postMessage({ active: active() });
            });
            const shortcut = event => {
                if (!event.isTrusted || !event.shiftKey || event.isComposing || event.repeat || document.querySelector("dialog[open]")) return;
                const command = event.metaKey || event.ctrlKey;
                let action;
                if (event.key === "Enter" && command) action = event.altKey ? "batch" : "draft";
                else if (event.altKey && !command) action = { KeyM: "minimize", KeyC: "compact", KeyO: "studio" }[event.code];
                if (!action) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                port.postMessage({ shortcut: action });
            };
            window.addEventListener("keydown", shortcut, true);
            // Keystrokes in TypeR's own panel don't bubble to the editor.
            const panel = document.getElementById("panel-frame");
            if (panel) {
                const listen = () => panel.contentDocument?.addEventListener("keydown", shortcut, true);
                panel.addEventListener("load", listen);
                listen();
            }
            port.postMessage({ ready: true, count, fontCount, source: profile?.source, remaining: app.docs.length, compact, active: active() });
        };
        if (studio.booted) ready();
        else window.addEventListener("typer-booted", ready, { once: true });
    }
    window.addEventListener("message", connect);
    return true;
})
