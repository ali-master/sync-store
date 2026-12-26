import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export const sdk = "client-sdk";
export const packages = [
  sdk,
  "cache",
  "collab",
  "durable-objects",
  "flags",
  "kv",
  "locks",
  "presence",
  "pubsub",
  "queues",
  "rate-limiter",
  "scheduler",
  "schema",
  "storage",
  "webhooks",
];

export const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
export const manifest = (dir) => JSON.parse(readFileSync(dir + "/package.json", "utf8"));

function stable(version) {
  assert(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version),
    "Expected a stable version: " + version,
  );
  return version.split(".").map(Number);
}

// Each package has its own baseline. A missed push must not lose unpublished changes.
export function plan(folders = packages) {
  const changes = [];
  for (const folder of folders) {
    const dir = "packages/" + folder;
    const { name, version, private: internal, publishConfig } = manifest(dir);
    assert(!internal && publishConfig?.access === "public", "Not public: " + dir);
    assert.equal(name, "@usex/" + (folder === sdk ? "sync-store" : folder));
    const prefix = (folder === sdk ? "sdk" : folder) + "-v";
    const previous = git(
      "tag",
      "--merged",
      "HEAD",
      "--sort=-version:refname",
      "--list",
      prefix + "*",
    )
      .split("\n")
      .find((tag) => /^\d+\.\d+\.\d+$/.test(tag.slice(prefix.length)));
    assert(previous, "Missing release baseline for " + name + ". Fetch all tags.");
    if (!git("diff", "--name-only", previous, "HEAD", "--", dir)) continue;
    const last = previous.slice(prefix.length);
    const [major, minor, patch] = stable(last);
    const current = stable(version);
    const difference = current[0] - major || current[1] - minor || current[2] - patch;
    assert(difference >= 0, name + " is behind " + previous);
    // Keep an explicit bump or resume a version commit whose publish step failed.
    const next = difference ? version : [major, minor, patch + 1].join(".");
    changes.push({ folder, dir, name, version: next, previous, tag: prefix + next });
  }
  return changes;
}

export function bump(changes) {
  for (const { dir, version } of changes) {
    const file = dir + "/package.json";
    const before = readFileSync(file, "utf8");
    if (manifest(dir).version === version) continue;
    writeFileSync(file, before.replace(/^([ \t]*"version"\s*:\s*)"[^"]+"/m, '$1"' + version + '"'));
    assert.equal(manifest(dir).version, version);
  }
}

export function notes({ name, version, dir, previous, tag }, repo) {
  const url = `https://github.com/${repo}`;
  const log = git("log", "--format=%H %s", previous + "..HEAD", "--", dir);
  const items = log
    .split("\n")
    .filter((line) => !line.endsWith(" chore(release): version packages"))
    .map((line) => {
      const [sha, ...words] = line.split(" ");
      const subject = words
        .join(" ")
        .replace(/[@<>[\]\\`]/g, " ")
        .trim();
      return `- ${subject} ([${sha.slice(0, 7)}](${url}/commit/${sha}))`;
    });
  return [
    `## Changes in ${name} ${version}`,
    "",
    ...items,
    "",
    "## Install",
    "",
    "```sh",
    `npm install ${name}@${version}`,
    "```",
    "",
    `[npm](https://www.npmjs.com/package/${name}/v/${version}) · [Compare releases](${url}/compare/${previous}...${tag})`,
  ].join("\n");
}
