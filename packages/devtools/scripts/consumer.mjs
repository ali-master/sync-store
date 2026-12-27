import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
for (const name of Object.keys(pkg.exports)) {
  const spec = pkg.name + name.slice(1);
  const esm = await import(spec);
  const cjs = require(spec);
  assert.ok(Object.keys(esm).length);
  for (const key of Object.keys(esm))
    assert.equal(typeof cjs[key], typeof esm[key], spec + "." + key);
}
const fixture = "test/fixtures/offline.synctrace";
const run = (...args) => execFileSync(process.execPath, ["cli.mjs", ...args], { encoding: "utf8" });
assert.equal(JSON.parse(run("ci", fixture)).overBudget, false);
assert.throws(
  () => run("ci", fixture, "--pending", "0"),
  (e) => e.status === 1,
);
assert.match(run("html", fixture), /<details>/);
const child = spawn(process.execPath, ["cli.mjs", "mcp", fixture], {
  stdio: ["pipe", "pipe", "inherit"],
});
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
async function rpc(id, method, params) {
  send({ id, method, params });
  const reply = JSON.parse((await lines.next()).value);
  assert.equal(reply.id, id);
  assert.equal(reply.error, undefined);
  return reply.result;
}
const timeout = setTimeout(() => child.kill(), 10000);
try {
  const init = await rpc(1, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "smoke", version: "1" },
  });
  assert.equal(init.serverInfo.name, "sync-store-devtools");
  send({ method: "notifications/initialized" });
  const list = await rpc(2, "tools/list", {});
  assert.deepEqual(list.tools.map((t) => t.name).sort(), [
    "sync_diagnose",
    "sync_lineage",
    "sync_regression",
  ]);
  const analysis = await rpc(3, "tools/call", { name: "sync_diagnose", arguments: {} });
  assert.match(analysis.content[0].text, /Concurrent versions/);
  console.log("Module formats, CLI budgets, HTML and MCP stdio passed");
} finally {
  clearTimeout(timeout);
  child.stdin.end();
  child.kill();
}
