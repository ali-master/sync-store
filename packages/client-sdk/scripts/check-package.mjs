import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const sdk = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8"));
const npmCli = join(
  dirname(createRequire(import.meta.url).resolve("npm/package.json")),
  "bin/npm-cli.js",
);
const checkNode = process.argv.includes("--node");
const consumer = mkdtempSync(join(tmpdir(), "sync-store-consumer-"));

/** Exercise the packed SDK outside the workspace so missing exports cannot hide behind source aliases. */
function run(command, args, cwd = consumer) {
  const executable = command === "npm" || command === "bun" ? process.execPath : command;
  const parameters = command === "npm" ? [npmCli, ...args] : args;
  execFileSync(executable, parameters, { cwd, stdio: "inherit", timeout: 180_000 });
}

try {
  const archive = join(consumer, "sdk.tgz");
  run("bun", ["pm", "pack", "--filename", archive], sdk);
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true }));
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--omit=optional",
    archive,
  ]);
  // The core and advanced entry points must work without the optional React peer.
  run("bun", [
    "--input-type=module",
    "-e",
    `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    const require = createRequire(import.meta.url);
    assert.throws(() => require.resolve('react'));
    for (const name of ['@usex/sync-store-sdk', '@usex/sync-store-sdk/advanced']) {
      assert.ok(await import(name));
      assert.ok(require(name));
    }
  `,
  ]);
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    `react@${manifest.devDependencies.react}`,
    `@types/react@${manifest.devDependencies["@types/react"]}`,
    `@types/node@${manifest.devDependencies["@types/node"]}`,
    `typescript@${manifest.devDependencies.typescript}`,
  ]);
  const installed = join(consumer, "node_modules/@usex/sync-store-sdk");
  const packedManifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(packedManifest.exports).sort(), [".", "./advanced", "./react", "./server"]);
  for (const entry of Object.values(manifest.exports)) {
    for (const path of Object.values(entry)) assert.ok(readFileSync(join(installed, path)).length);
  }
  writeFileSync(
    join(consumer, "runtime.mjs"),
    `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
for (const load of [name => import(name), name => require(name)]) {
  assert.equal(typeof (await load('@usex/sync-store-sdk/server')).ServerStorageClient, 'function');
  const core = await load('@usex/sync-store-sdk');
  const advanced = await load('@usex/sync-store-sdk/advanced');
  assert.equal(typeof (await load('@usex/sync-store-sdk/react')).SyncProvider, 'function');
  assert.equal(typeof core.SyncStore, 'function');
  assert.equal(typeof core.SyncStore.connect, 'function');
  assert.equal('RemoteStorage' in core, false);
  assert.equal('createRemoteStorage' in core, false);
  // Loading the optional crypto chunk must work through both ESM and CommonJS exports.
  const pinned = new advanced.HttpTransport({
    serverUrl: 'https://example.invalid', mode: advanced.TransportMode.HTTP,
    userId: 'consumer', instanceId: 'package-check', postQuantumPublicKey: 'AA==',
  });
  assert.equal((await pinned.getItem('test')).error, 'Invalid X-Wing public key');
  pinned.destroy();
  const emitter = new advanced.EventEmitter();
  let received;
  emitter.on('value', value => { received = value; });
  await emitter.emit('value', 42);
  assert.equal(received, 42);
  const client = new core.SyncStore({ userId: 'consumer', autoConnect: false, mode: 'http' });
  try {
    await client.setItem('value', { count: 42 });
    assert.deepEqual(client.getItem('value'), { count: 42 });
    await client.removeItem('value');
    assert.equal(client.getItem('value'), null);
  } finally { client.destroy(); }
}
`,
  );
  if (checkNode) run("node", ["runtime.mjs"]);
  run("bun", ["runtime.mjs"]);
  const source = `
import { SyncStore } from '@usex/sync-store-sdk';
import { EventEmitter, HttpTransport, TransportMode, type BatchOperation, type BatchResult, type SyncFilter } from '@usex/sync-store-sdk/advanced';
import { SyncProvider } from '@usex/sync-store-sdk/react';
export const store = new SyncStore({ userId: 'types', autoConnect: false });
export const connect = SyncStore.connect;
// @ts-expect-error removed class must not remain publicly importable
import type { RemoteStorage } from "@usex/sync-store-sdk";
// @ts-expect-error removed factory must not remain publicly importable
import type { createRemoteStorage } from "@usex/sync-store-sdk";
export const emitter = new EventEmitter<{ value: number }>();
export const transport = new HttpTransport({ serverUrl: 'http://localhost', userId: 'types', instanceId: 'test', mode: TransportMode.HTTP });
export const provider = SyncProvider;
export const batch = (operations: BatchOperation[]): Promise<BatchResult> => store.executeBatch(operations);
export const filter = (value: SyncFilter) => store.setSyncFilter(value);
// @ts-expect-error event payloads must keep their declared type
emitter.emit('value', 'invalid');
`;
  for (const ext of ["mts", "cts"]) writeFileSync(join(consumer, `consumer.${ext}`), source);
  run("bun", [
    "node_modules/typescript/bin/tsc",
    "--strict",
    "--declaration",
    "--emitDeclarationOnly",
    "--module",
    "NodeNext",
    "--moduleResolution",
    "NodeNext",
    "--target",
    "ES2022",
    "consumer.mts",
    "consumer.cts",
  ]);
  run("bun", [
    "node_modules/typescript/bin/tsc",
    "--strict",
    "--noEmit",
    "--module",
    "ESNext",
    "--moduleResolution",
    "bundler",
    "--target",
    "ES2022",
    "consumer.mts",
  ]);
  run("bun", ["build", "consumer.mts", "--target", "browser", "--outfile", "browser.js"]);
  console.log(
    "Packed SDK passed npm CLI installation (on Bun), Bun runtime and consumer declaration checks.",
  );
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
