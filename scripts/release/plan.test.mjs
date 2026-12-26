import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bump, git, manifest, notes, packages, plan, sdk } from "./plan.mjs";

test("release scope matches the public workspaces", () => {
  assert.equal(packages.length, 15);
  for (const folder of packages) {
    const pkg = manifest("packages/" + folder);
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
    const name = folder === sdk ? "@usex/sync-store" : "@usex/kv";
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
