self.onmessage = async ({ data }) => {
    try {
        // Chromium can dispatch the first message while libarchive awaits WebAssembly.
        // Register the listener synchronously and initialize inside it.
        const { extract } = await import("archive-wasm");
        const files = [];
        const names = new Set();
        let count = 0;
        let remaining = 512n * 1024n * 1024n;
        for (const entry of extract(data)) {
            if (++count > 20000) throw Error("Trop d’entrées dans l’archive.");
            if (entry.type !== "FILE" || entry.link || !entry.path) continue;
            const parts = entry.path.split(/[\\/]/);
            const base = parts.pop();
            if (parts.includes("__MACOSX") || base.startsWith("._") || !/\.ps[db]$/i.test(base)) continue;
            if (files.length >= 100 || entry.size < 0n || (remaining -= entry.size) < 0n)
                throw Error("Limite de 100 documents ou 512 Mio décompressés dépassée.");
            let name = base;
            for (let i = 2; names.has(name.toLowerCase()); i++)
                name = base.slice(0, -4) + " (" + i + ")" + base.slice(-4);
            names.add(name.toLowerCase());
            const bytes = new Uint8Array(entry.data);
            if (String.fromCharCode(...bytes.subarray(0, 4)) !== "8BPS") throw Error("PSD invalide dans l’archive.");
            files.push(new File([bytes], name, { type: "image/vnd.adobe.photoshop" }));
        }
        if (!files.length) throw Error("Aucun PSD ou PSB dans cette archive.");
        self.postMessage({ files });
    } catch (error) {
        self.postMessage({ error: "Lecture de l’archive impossible. " + error.message });
    }
};
