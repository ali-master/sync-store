import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { bump, git, notes, plan, sdk } from "./plan.mjs";

const { GITHUB_REPOSITORY: repo, GITHUB_REF, RELEASE_DIR } = process.env;
assert.equal(repo, "ali-master/sync-store");
assert.equal(GITHUB_REF, "refs/heads/master");
const changes = plan();
assert(changes.length, "Empty release plan");
const registry = "--registry=https://registry.npmjs.org/";

function published(pkg) {
  const view = spawnSync(
    "npm",
    ["view", pkg.spec, "dist.integrity", "--json", "--prefer-online", registry],
    { encoding: "utf8", timeout: 45_000 },
  );
  if (view.status !== 0 && /\bE404\b/.test(view.stderr || "")) return false;
  assert.equal(view.status, 0, "Registry lookup failed for " + pkg.spec + ": " + view.stderr);
  assert.equal(
    JSON.parse(view.stdout),
    pkg.integrity,
    "Different content already published at " + pkg.spec,
  );
  return true;
}

function publish(pkg) {
  if (pkg.exists) return;
  execFileSync(
    "npm",
    [
      "publish",
      pkg.file,
      "--access=public",
      "--tag=latest",
      "--provenance",
      "--ignore-scripts",
      registry,
    ],
    { stdio: "inherit" },
  );
}

async function release(pkg) {
  // A new version may take several minutes to reach all npm mirrors.
  for (let attempt = 0; !pkg.exists && !published(pkg); attempt++) {
    assert(attempt < 40, "Timed out verifying " + pkg.spec + ". Re-run the workflow.");
    await sleep(15_000);
  }
  execFileSync(
    "gh",
    [
      "release",
      "create",
      pkg.tag,
      "--repo",
      repo,
      "--target",
      git("rev-parse", "HEAD"),
      "--title",
      pkg.name + " v" + pkg.version,
      "--latest=false",
      "--notes-file",
      "-",
    ],
    { input: notes(pkg, repo), stdio: ["pipe", "inherit", "inherit"] },
  );
}

// Check all identities before the first write. Never replace an unrelated npm version.
for (const pkg of changes) {
  pkg.spec = pkg.name + "@" + pkg.version;
  pkg.file = resolve(RELEASE_DIR, pkg.folder + ".tgz");
  const meta = JSON.parse(execFileSync("tar", ["-xOzf", pkg.file, "package/package.json"]));
  assert.equal(meta.name, pkg.name);
  assert.equal(meta.version, pkg.version);
  assert.equal(meta.publishConfig.access, "public");
  assert(!meta.private);
  assert(
    !meta.publishConfig.registry || meta.publishConfig.registry === "https://registry.npmjs.org/",
  );
  pkg.integrity = "sha512-" + createHash("sha512").update(readFileSync(pkg.file)).digest("base64");
  pkg.exists = published(pkg);
}

bump(changes);
execFileSync("bun", ["install", "--lockfile-only", "--ignore-scripts"], { stdio: "inherit" });
git("add", "--", "bun.lock", ...changes.map((pkg) => pkg.dir + "/package.json"));
if (git("diff", "--cached", "--name-only")) {
  git(
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    "chore(release): version packages",
  );
}
// Fast-forward only. A newer push will pick up all changes since the previous tags.
git("push", "origin", "HEAD:refs/heads/master");

if (changes[0].folder === sdk) {
  const client = changes.shift();
  publish(client);
  await release(client);
}
for (const pkg of changes) publish(pkg);
for (const pkg of changes) await release(pkg);
