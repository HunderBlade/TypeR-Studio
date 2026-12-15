// A universal Node-API module for both Mac builds. No Electron-specific headers.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

if (process.platform === "darwin") {
  const include = path.resolve(path.dirname(process.execPath), "../include/node");
  execFileSync("xcrun", [
    "clang", "-arch", "arm64", "-arch", "x86_64", "-mmacosx-version-min=12.0",
    "-fobjc-arc", "-bundle", "-undefined", "dynamic_lookup", "-framework", "AppKit",
    "-I", include, "native/scroll.m", "-o", "src/scroll.node",
  ], { cwd: path.resolve(__dirname, ".."), stdio: "inherit" });
}
