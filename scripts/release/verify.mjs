import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bump, git, manifest, plan, sdk } from "./plan.mjs";

const changes = plan();
const out = resolve(process.env.RELEASE_DIR);
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: "inherit" });
const npmPack = (spec, cwd) =>
  JSON.parse(
    execFileSync("npm", ["pack", spec, "--ignore-scripts", "--json"], { cwd, encoding: "utf8" }),
  )[0];

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    "changed=" + Boolean(changes.length) + "\nsha=" + git("rev-parse", "HEAD") + "\n",
  );
}
if (!changes.length) {
  console.log("No public packages changed.");
  process.exit(0);
}
console.table(changes);
mkdirSync(out, { recursive: true });
run(".", "bun", "install", "--frozen-lockfile", "--ignore-scripts");
bump(changes);

const consumer = mkdtempSync(join(tmpdir(), "sync-store-consumer-"));
try {
  const client = manifest("packages/" + sdk);
  const dependencies = { [client.name]: client.version };
  if (changes[0].folder !== sdk) {
    // Bun links the local SDK workspace. Populate its dist from npm without building it.
    const pkg = npmPack(client.name + "@" + client.version, consumer);
    assert.equal(pkg.version, client.version);
    run(
      "packages/" + sdk,
      "tar",
      "-xzf",
      join(consumer, pkg.filename),
      "--strip-components=1",
      "package/dist",
    );
  } else {
    dependencies.react = client.devDependencies.react;
    dependencies["@types/react"] = client.devDependencies["@types/react"];
  }

  const entries = [];
  for (const { dir, folder, name, version } of changes) {
    const pkg = manifest(dir);
    run(dir, "bun", "run", "test:types");
    if (pkg.scripts.test) run(dir, "bun", "run", "test");
    run(dir, "bun", "run", "build");
    const file = join(out, folder + ".tgz");
    run(dir, "bun", "pm", "pack", "--ignore-scripts", "--filename", file, "--quiet");
    const contents = execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).trim().split("\n");
    for (const path of contents) {
      if ((folder === "cli" || folder === "devtools") && path === "package/cli.mjs") continue;
      assert(
        /^package\/(package\.json|README\.md|LICENSE(\.md)?|dist\/[\w./-]+\.(?:[cm]?js|d\.[cm]?ts)(?:\.map)?)$/.test(
          path,
        ) && !path.includes(".."),
        "Unexpected package file: " + path,
      );
    }
    const packed = JSON.parse(execFileSync("tar", ["-xOzf", file, "package/package.json"]));
    assert.equal(packed.name, name);
    assert.equal(packed.version, version);
    assert(!JSON.stringify(packed).includes("workspace:"));
    dependencies[name] = "file:" + file;
    for (const subpath of Object.keys(pkg.exports)) entries.push(name + subpath.slice(1));
  }

  // Test the actual published entry points, including packages without a unit test script.
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true, dependencies }));
  run(consumer, "npm", "install", "--ignore-scripts", "--no-audit", "--no-fund");
  writeFileSync(
    join(consumer, "check.mjs"),
    `
    import { createRequire } from "node:module";
    import assert from "node:assert/strict";
    const require = createRequire(import.meta.url);
    for (const name of ${JSON.stringify(entries)}) {
      const esm = await import(name);
      const cjs = require(name);
      assert(Object.keys(cjs).length > 0, name);
      for (const key of Object.keys(cjs)) {
        if (key !== "__esModule") assert.equal(typeof esm[key], typeof cjs[key], name + "." + key);
      }
    }
  `,
  );
  run(consumer, "node", "check.mjs");
  run(consumer, "bun", "check.mjs");
  writeFileSync(
    join(consumer, "check.mts"),
    entries
      .map(
        (name, i) => "import * as p" + i + " from " + JSON.stringify(name) + "; void p" + i + ";",
      )
      .join("\n"),
  );
  run(
    consumer,
    resolve("node_modules/.bin/tsc"),
    "--ignoreConfig",
    "--strict",
    "--noEmit",
    "--module",
    "nodenext",
    "--target",
    "es2023",
    "--typeRoots",
    resolve("node_modules/@types"),
    "--types",
    "node",
    "check.mts",
  );
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
