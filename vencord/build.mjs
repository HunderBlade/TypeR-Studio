import { build } from "esbuild";
import { cp, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const out = "dist/typeRStudio.desktop";
await cp("typeRStudio.desktop", out, { recursive: true });
await cp("../assets/brand/typer-studio-touch-icon.png", out + "/icon.png");
await build({
    entryPoints: ["archive.mjs"],
    outfile: out + "/archive.js",
    bundle: true,
    minify: true,
    format: "esm",
    external: ["module", "node:*"],
    plugins: [{
        name: "inline-libarchive",
        setup(builder) {
            builder.onLoad({ filter: /libarchive\.mjs$/ }, async ({ path }) => {
                const js = await readFile(path, "utf8");
                const wasm = await readFile(path.replace(/mjs$/, "wasm"), "base64");
                const declaration = "var wasmBinary\n";
                if (!js.includes(declaration)) throw Error("Version de libarchive incompatible");
                return { contents: js.replace(declaration, () =>
                    `var wasmBinary = Uint8Array.from(atob("${wasm}"), c => c.charCodeAt(0));`
                ).replace("new URL('libarchive.wasm', import.meta.url).href", '"libarchive.wasm"') };
            });
        }
    }]
});

const licenses = await Promise.all(["leveldb", "errors"].map(name =>
    readFile("node_modules/@jsprismarine/" + name + "/LICENSE", "utf8")));
await build({
    entryPoints: ["styles.mjs"],
    outfile: out + "/styles.js",
    platform: "node",
    format: "esm",
    bundle: true,
    minify: true,
    banner: { js: "/*!\n" + [...new Set(licenses)].join("\n") + "\n*/" },
    define: { "import.meta.url": '""' }
});
