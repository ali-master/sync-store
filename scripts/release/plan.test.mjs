import assert from "node:assert/strict";
import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { bump, git, manifest, notes, packageName, packages, plan, sdk } from "./plan.mjs";

test("every workspace uses a unique Sync Store npm name", () => {
  const names = new Set();
  const workspaces = manifest(".").workspaces.map((dir) => dir + "/package.json");
  const files = globSync(["package.json", ...workspaces]);
  assert(files.includes("packages/client-sdk/package.json"));
  for (const file of files) {
    const dir = dirname(file);
    const { name } = manifest(dir);
    assert.match(name, /^@usex\/sync-store-[a-z0-9]+(?:-[a-z0-9]+)*$/, file);
    assert(!names.has(name), "Duplicate workspace name: " + name);
    names.add(name);
  }
  assert.equal(manifest("packages/client-sdk").name, "@usex/sync-store-sdk");
});

test("release scope contains only public Sync Store workspaces", () => {
  const publicFolders = globSync("packages/*/package.json")
    .map(dirname)
    .filter((dir) => manifest(dir).publishConfig?.access === "public" && !manifest(dir).private)
    .map((dir) => dir.split(/[\\/]/).pop());
  assert.deepEqual([...packages].sort(), publicFolders.sort());
  assert.equal(packages[0], sdk);
  for (const folder of packages) {
    const pkg = manifest("packages/" + folder);
    assert.equal(pkg.name, packageName(folder));
    assert.equal(pkg.publishConfig?.access, "public");
    assert(!pkg.private);
    assert(pkg.scripts.build && pkg.scripts["test:types"]);
  }
});

test("independent tags, interrupted releases and explicit version bumps", (t) => {
  const root = process.cwd();
  const temp = mkdtempSync(join(tmpdir(), "release-plan-"));
  t.after(() => {
    process.chdir(root);
    rmSync(temp, { recursive: true, force: true });
  });
  process.chdir(temp);
  git("init", "--quiet", "-b", "master");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "test");
  const folders = [sdk, "kv"];
  function commit(subject) {
    git("add", ".");
    git("commit", "-qm", subject);
  }
  function save(folder, version) {
    const name = packageName(folder);
    const dir = "packages/" + folder;
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      dir + "/package.json",
      JSON.stringify({ name, version, publishConfig: { access: "public" } }, null, 2),
    );
  }
  save(sdk, "0.5.0");
  save("kv", "0.2.0");
  commit("initial");
  assert.throws(() => plan(folders), /baseline/);
  save("devtools", "1.0.0");
  assert.equal(plan(["devtools"])[0].tag, "devtools-v1.0.0");
  save("audit", "0.1.0");
  commit("feat(audit): publish signed audit client");
  const [first] = plan(["audit"]);
  assert.equal(first.tag, "audit-v0.1.0");
  assert.doesNotMatch(notes(first, "org/repo"), /null|undefined/);
  git("tag", first.tag);
  assert.deepEqual(plan(["audit"]), []);
  git("tag", "sdk-v0.5.0");
  git("tag", "kv-v0.2.0");
  writeFileSync("README.md", "docs");
  commit("docs: unrelated");
  assert.deepEqual(plan(folders), []);

  writeFileSync("packages/kv/index.ts", "v2");
  commit("fix(kv): preserve expiry");
  const [kv] = plan(folders);
  assert.deepEqual(
    plan(folders).map((p) => p.tag),
    ["kv-v0.2.1"],
  );
  bump([kv]);
  commit("chore(release): version packages");
  assert.deepEqual(plan(folders), [kv]);
  const body = notes(kv, "org/repo");
  assert.match(body, /preserve expiry/);
  assert.doesNotMatch(body, /unrelated|chore\(release\)/);

  save(sdk, "0.6.0");
  commit("feat(sdk): add client");
  assert.deepEqual(
    plan(folders).map((p) => p.tag),
    ["sdk-v0.6.0", "kv-v0.2.1"],
  );
  git("tag", "kv-v0.2.1");
  git("tag", "sdk-v0.6.0");
  assert.deepEqual(plan(folders), []);
  save(sdk, "0.4.0");
  commit("downgrade");
  assert.throws(() => plan(folders), /behind/);
});
