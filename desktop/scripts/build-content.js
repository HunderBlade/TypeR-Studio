// Puts a copy of the site's app in content/: what the desktop app opens with, even on a first
// launch with no connection.

const fs = require("fs");
const path = require("path");
const { REPO, describe } = require("./site-files");
const pkg = require("../package.json");

require("./build-scroll");

const target = path.resolve(__dirname, "..", "content");
fs.rmSync(target, { recursive: true, force: true });

const { id, files } = describe();
for (const file of Object.keys(files)) {
  const to = path.join(target, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(REPO, file), to);
}
fs.writeFileSync(path.join(target, "content.json"), JSON.stringify({ id, builtAt: Date.now(), minShell: pkg.minContentShell, files }));

const bytes = Object.values(files).reduce((total, file) => total + file.size, 0);
console.log(`Content ${id}: ${Object.keys(files).length} files, ${(bytes / 1048576).toFixed(1)} MB.`);
