import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "./src/index.js";

const sql = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const db = new DatabaseSync(":memory:");
db.exec(sql("schema.sql"));
const env = { DB: { prepare: (query) => ({ bind: (...args) => ({ run: () => db.prepare(query).run(...args) }) }) } };
const example = { campaign: 2, variant: "B", round: 1, token: "a".repeat(32), action: "view" };
const post = (values, origin = "null", bindings = env) => worker.fetch(new Request("https://stats.teamscanr.fr/studio-promo", {
  method: "POST", headers: origin ? { Origin: origin } : {}, body: JSON.stringify({ ...example, ...values }),
}), bindings);

assert.equal((await post({}, "https://example.com")).status, 403);
assert.equal((await post({}, "null", { PROMO_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
for (const values of [{ variant: "A" }, { action: "install" }, { campaign: 0 }, { token: "no" }, { round: 3 }]) {
  assert.equal((await post(values)).status, 400);
}
assert.equal((await post({ token: "x".repeat(512) })).status, 413);
assert.equal((await post({})).status, 204);
await post({ action: "later" });
await post({ round: 2, action: "download" }, "");
await post({ round: 2, action: "view" });
await post({ round: 2, action: "download" });
await post({ token: "b".repeat(32), action: "close" });
await post({ token: "c".repeat(32), variant: "D", action: "try" });
assert.deepEqual(db.prepare(sql("promo-results.sql")).all().map(row => Object.values(row)), [
  [2, "B", 2, 3, 1, 50, 0, 1, 1],
  [2, "D", 1, 1, 0, 0, 1, 0, 0],
]);
assert.equal((await worker.fetch(new Request("https://stats.teamscanr.fr/"), env)).status, 403);
db.close();
console.log("Studio promo collector and results passed");
