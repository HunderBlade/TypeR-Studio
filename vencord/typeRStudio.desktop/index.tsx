// SPDX-License-Identifier: GPL-3.0-or-later
import "./style.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin, { PluginNative } from "@utils/types";
import { Message } from "@vencord/discord-types";
import { ChannelStore, DraftType, Menu, MessageStore, SelectedChannelStore, UploadAttachmentStore, UploadHandler } from "@webpack/common";
import icon from "file://icon.png?base64";
import workerSource from "file://archive.js";

const Native = VencordNative.pluginHelpers.TypeRStudio as PluginNative<typeof import("./native")>;
const origin = "https://typer.hayasaku.fr";
type Attachment = Message["attachments"][number];
let session: { open(channelId: string, attachment: Attachment): void; restore(): void; close(): void; } | undefined;

async function readFiles(attachment: Attachment, signal: AbortSignal): Promise<File[]> {
    if (attachment.size > 512 * 1024 ** 2) throw Error("Pièce jointe supérieure à 512 Mio.");
    const data = await Native.download(attachment.url);
    signal.throwIfAborted();
    if (/\.ps[db]$/i.test(attachment.filename))
        return [new File([data], attachment.filename, { type: "image/vnd.adobe.photoshop" })];

    const src = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    try {
        const worker = new Worker(src, { type: "module" });
        try {
            return await new Promise<File[]>((resolve, reject) => {
                const timeout = setTimeout(() => reject(Error("Extraction trop longue.")), 120000);
                const finish = () => clearTimeout(timeout);
                signal.addEventListener("abort", () => { finish(); reject(signal.reason); }, { once: true });
                worker.onerror = () => { finish(); reject(Error("Impossible de décoder l’archive.")); };
                worker.onmessage = ({ data }) => {
                    finish();
                    if (data.error) reject(Error(data.error));
                    else resolve(data.files);
                };
                worker.postMessage(data, [data]);
            });
        } finally {
            worker.terminate();
        }
    } finally {
        URL.revokeObjectURL(src);
    }
}

function openEditor(channelId: string, attachment: Attachment) {
    if (session) {
        session.restore();
        return session.open(channelId, attachment);
    }
    const controller = new AbortController();
    const { signal } = controller;
    const root = document.createElement("section");
    const bar = document.createElement("div");
    const status = document.createElement("span");
    const frame = document.createElement("iframe");
    const resume = document.createElement("button");
    const id = crypto.randomUUID();
    root.className = "typer-editor";
    bar.className = "typer-bar";
    status.setAttribute("role", "status");
    frame.style.visibility = "hidden";
    frame.title = "TypeR Studio";
    frame.referrerPolicy = "no-referrer";
    resume.className = "typer-resume";
    resume.style.display = "none";
    resume.textContent = "Revenir à TypeR Studio";
    const mac = /Mac/.test(navigator.platform);
    const altShift = mac ? "⌥⇧" : "Alt+Maj+";
    resume.title = resume.textContent + " (" + altShift + "M)";
    const logo = document.createElement("img");
    logo.src = "data:image/png;base64," + icon;
    logo.alt = "TypeR Studio";
    logo.width = logo.height = 21;
    bar.append(logo, status);
    root.append(bar, frame);
    function button(label: string, click: () => void, keys?: string) {
        const el = document.createElement("button");
        el.type = "button";
        el.title = keys ? label + " (" + keys + ")" : label;
        el.textContent = label;
        el.onclick = click;
        bar.append(el);
        return el;
    }
    function minimize() {
        root.style.display = "none";
        resume.style.display = "block";
    }
    function restore() {
        root.style.display = "flex";
        resume.style.display = "none";
        frame.focus();
    }
    resume.onclick = restore;
    const { port1: port, port2 } = new MessageChannel();
    function close() {
        controller.abort();
        port.close();
        root.remove();
        resume.remove();
        session = undefined;
    }
    session = { open, restore, close };
    const sources = new Map<string, { channelId: string; archive: boolean; }>();
    let loading = false;
    let queued: [string, Attachment] | undefined;
    let current = attachment;
    type Action = "save" | "draft" | "batch" | "studio";
    let pending: Action | undefined;
    let opened = false;
    function report(text: string) {
        status.textContent = text;
        status.title = text;
        for (const action of [save, draft, batch, desktop]) action.disabled = !opened || loading || !!pending;
        compact.disabled = !ready;
    }
    function request(action: Action) {
        if (!opened || loading || pending) return;
        pending = action;
        report(action === "batch" ? "Préparation des pages modifiées…" : "Préparation du document actif…");
        port.postMessage({ export: action === "batch" ? "batch" : "page" });
    }
    function toggleCompact() {
        if (ready) port.postMessage({ toggleCompact: true });
    }
    const save = button("Enregistrer sous…", () => request("save"));
    const desktop = button("Ouvrir dans Studio", () => request("studio"), altShift + "O");
    const batch = button("Joindre les pages modifiées", () => request("batch"), mac ? "⌘⌥⇧Entrée" : "Ctrl+Alt+Maj+Entrée");
    batch.hidden = true;
    const draft = button("Ajouter au brouillon", () => request("draft"), mac ? "⌘⇧Entrée" : "Ctrl+Maj+Entrée");
    draft.className = "typer-primary";
    const compact = button("Mode compact", toggleCompact, altShift + "C");
    button("Réduire", minimize, altShift + "M");
    window.addEventListener("keydown", event => {
        if (!event.isTrusted || !event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey || event.repeat || event.isComposing) return;
        const hidden = root.style.display === "none";
        if (event.code === "KeyM") hidden ? restore() : minimize();
        else if (!hidden && event.code === "KeyC") toggleCompact();
        else if (!hidden && event.code === "KeyO") request("studio");
        else return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, { capture: true, signal });
    const exit = button("Fermer", () => {
        if (pending) return;
        if (!ready || exit.textContent === "Confirmer la fermeture") return close();
        port.postMessage({ checkClose: true });
    });
    function confirmClose() {
        const previous = status.textContent;
        exit.textContent = "Confirmer la fermeture";
        report("Les modifications non enregistrées risquent d’être perdues.");
        setTimeout(() => {
            exit.textContent = "Fermer";
            if (status.textContent?.startsWith("Les modifications")) report(previous || "");
        }, 4000);
    }

    async function addToDraft(pages: File[], source: string) {
        const channelId = sources.get(source)?.channelId;
        if (!channelId) throw Error("Rouvre la pièce jointe d’origine pour retrouver sa discussion ou utilise Enregistrer sous…");
        const channel = ChannelStore.getChannel(channelId);
        if (!channel || SelectedChannelStore.getChannelId() !== channelId)
            throw Error("Reviens dans la discussion d’origine avant d’ajouter le fichier.");
        const type = DraftType.ChannelMessage;
        const uploads = () => UploadAttachmentStore.getUploads(channelId, type);
        const previous = new Set(uploads().map(upload => upload.id));
        minimize();
        await UploadHandler.promptToUpload(pages, channel, type);
        if (signal.aborted) return "";
        const added = uploads().filter(upload => !previous.has(upload.id));
        const matched = pages.filter(file => {
            const index = added.findIndex(upload => upload.filename === file.name);
            if (index < 0) return false;
            added.splice(index, 1);
            return true;
        }).length;
        if (matched !== pages.length)
            throw Error(`Ajouts confirmés au brouillon : ${matched}/${pages.length}. Vérifie le brouillon avant de réessayer.`);
        return (pages.length === 1 ? pages[0].name + " ajouté" : pages.length + " pages ajoutées") + " au brouillon.";
    }

    let files: File[] | undefined;
    let ready = false;
    let styleInfo = "";
    function finish(message: string) {
        loading = false;
        pending = undefined;
        report(message);
        if (!queued || signal.aborted) return;
        const next = queued;
        queued = undefined;
        restore();
        open(...next);
    }
    async function open(nextChannel: string, next: Attachment) {
        if (loading || pending) {
            queued = [nextChannel, next];
            return;
        }
        exit.textContent = "Fermer";
        current = next;
        sources.set(next.id, { channelId: nextChannel, archive: /\.(zip|rar)$/i.test(next.filename) });
        loading = true;
        report("Téléchargement de " + next.filename + "…");
        try {
            files = await readFiles(next, signal);
            if (!ready) report("Chargement de Studio…");
            sendFiles();
        } catch (error) {
            if (ready) revealFrame();
            finish(String(error));
        }
    }
    function sendFiles() {
        if (!ready || !files || signal.aborted) return;
        report("Ouverture de " + files.length + " document(s)…");
        port.postMessage({ files, source: current.id, archive: sources.get(current.id)?.archive });
        files = undefined;
    }
    port.onmessage = async ({ data }) => {
        if (Number.isSafeInteger(data.fontRequest)) {
            await Native.requestFont(id, data.fontRequest, data.name).catch(() => {});
            return;
        }
        if (typeof data.compact === "boolean") {
            compact.setAttribute("aria-pressed", String(data.compact));
            if (!data.ready) frame.focus();
        }
        if (data.active) {
            batch.hidden = !sources.get(data.active.source)?.archive;
            opened = !!data.active.name;
            if (!pending && !loading && ready) report(opened ? data.active.name + " · " + styleInfo : "Aucun document ouvert.");
        }
        if (data.ready) {
            ready = true;
            compact.disabled = false;
            opened = data.remaining > 0;
            styleInfo = data.count == null ? "Styles locaux de Discord" : data.count + " styles de " + data.source;
            if (data.fontCount != null) {
                const system = mac ? "du Mac" : "Windows";
                styleInfo += data.fontCount ? ` · ${data.fontCount} polices ${system}` : ` · Polices ${system} indisponibles`;
            }
            if (!loading) {
                revealFrame();
                report(status.textContent || "");
            }
            sendFiles();
        } else if (typeof data.dirty === "boolean") {
            if (data.dirty) confirmClose();
            else close();
        } else if (data.shortcut && root.style.display !== "none") {
            if (data.shortcut === "minimize") minimize();
            else if (data.shortcut === "compact") toggleCompact();
            else if (["batch", "draft", "studio"].includes(data.shortcut)) request(data.shortcut);
        } else if (data.progress && pending === "batch") {
            report(`Préparation de la page ${data.progress}/${data.total}…`);
        } else if (typeof data.opened === "number") {
            revealFrame();
            opened = data.remaining > 0;
            if (data.opened && root.style.display !== "none") frame.focus();
            finish(data.opened ? current.filename + " · " + styleInfo : "Impossible d’ouvrir " + current.filename + ".");
        } else if (data.error) {
            revealFrame();
            finish(data.error);
        } else if (pending && (data.file || data.batch)) {
            let message: string;
            let saved = false;
            try {
                const pages: File[] = pending === "batch" ? data.batch : [data.file];
                if (!Array.isArray(pages) || !pages.length || pages.some(file => !(file instanceof File) || !/\.ps[db]$/i.test(file.name)))
                    throw Error("Format de sortie inattendu.");
                if (pending === "save" || pending === "studio") {
                    const name = pages[0].name.replace(/[\\/:\x00-\x1f]/g, "_");
                    const bytes = new Uint8Array(await pages[0].arrayBuffer());
                    if (pending === "studio") {
                        const file = await Native.openInStudio(name, bytes);
                        saved = true;
                        message = "Copie dans Téléchargements/TypeR Studio/" + file;
                        minimize();
                    } else {
                        saved = await Native.save(name, bytes);
                        message = saved ? "Copie enregistrée." : "Enregistrement annulé.";
                    }
                } else {
                    if (pending === "batch" && !sources.get(data.source)?.archive) throw Error("Rouvre l’archive d’origine.");
                    message = await addToDraft(pages, data.source);
                }
            } catch (error) {
                if (!signal.aborted) restore();
                message = String(error);
            }
            port.postMessage({ saved });
            finish(message);
        }
    };
    // If Studio needs a recovery dialog before boot, keep it accessible.
    function revealFrame() {
        clearTimeout(reveal);
        frame.style.visibility = "visible";
    }
    const reveal = setTimeout(revealFrame, 8000);
    signal.addEventListener("abort", () => clearTimeout(reveal), { once: true });
    let initialize = true;
    frame.onload = async () => {
        try {
            const first = initialize;
            initialize = false;
            if (await Native.connect(id, first) === false) return;
            if (!signal.aborted) frame.contentWindow!.postMessage("#" + id, origin, [port2]);
        } catch (error) {
            report(String(error));
        }
    };
    frame.src = origin + "/web/#" + id;
    document.body.append(root, resume);
    open(channelId, attachment);
}

const supported = /\.(ps[db]|zip|rar)$/i;
const links = 'a[href*="/attachments/"]';
let observer: MutationObserver | undefined;

function addButton(link: HTMLAnchorElement) {
    if (!link.querySelector("svg") || !supported.test(link.pathname)) return;
    const message = link.closest('[id^="chat-messages-"]');
    const ids = message?.id.match(/^chat-messages-(\d+)-(\d+)$/);
    const group = link.parentElement;
    if (!ids || !group || group.querySelector(".typer-open")) return;
    const [, channelId, messageId] = ids;
    const attachmentId = link.pathname.split("/")[3];
    const button = document.createElement("button");
    button.className = link.className + " typer-open";
    button.type = "button";
    button.title = "Modifier dans TypeR Studio";
    button.setAttribute("aria-label", button.title);
    const img = document.createElement("img");
    img.src = "data:image/png;base64," + icon;
    img.alt = "";
    img.width = img.height = 20;
    img.style.borderRadius = "4px";
    button.append(img);
    button.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        const attachment = MessageStore.getMessage(channelId, messageId)?.attachments.find(a => a.id === attachmentId);
        if (attachment) openEditor(channelId, attachment);
    };
    group.insertBefore(button, link);
}

function scan(node: Node) {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLAnchorElement && node.matches(links)) addButton(node);
    node.querySelectorAll<HTMLAnchorElement>(links).forEach(addButton);
}

const menu: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    const attachments = message?.attachments?.filter(a => supported.test(a.filename));
    if (!attachments?.length) return;
    if (session) {
        children.push(<Menu.MenuItem id="typer-resume" label="Revenir à TypeR Studio" action={() => session?.restore()} />);
    }
    const edit = (a: Attachment) => openEditor(message.channel_id, a);
    children.push(attachments.length === 1
        ? <Menu.MenuItem id="typer-open" label="Modifier dans TypeR Studio" action={() => edit(attachments[0])} />
        : <Menu.MenuItem id="typer-open" label="Modifier dans TypeR Studio">
            {attachments.map(a => <Menu.MenuItem key={a.id} id={"typer-" + a.id} label={a.filename} action={() => edit(a)} />)}
        </Menu.MenuItem>);
};

export default definePlugin({
    name: "TypeRStudio",
    description: "Ouvre les PSD, PSB, ZIP et RAR dans TypeR Studio et ajoute le document actif au brouillon.",
    authors: [{ name: "ImSakushi", id: 0n }],
    enabledByDefault: true,
    contextMenus: { message: menu },
    start() {
        scan(document.body);
        observer = new MutationObserver(records => {
            for (const record of records) record.addedNodes.forEach(scan);
        });
        observer.observe(document.body, { childList: true, subtree: true });
    },
    stop() {
        observer?.disconnect();
        document.querySelectorAll(".typer-open").forEach(button => button.remove());
        session?.close();
    }
});
