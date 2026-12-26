import { execFileSync } from "node:child_process";
import { manifest, packageName, packages } from "./plan.mjs";

// Run interactively as an npm maintainer, never from the publishing workflow.
const dry = process.argv.includes("--dry-run");
const names = packages.map((folder) => {
  const { name } = manifest("packages/" + folder);
  if (name !== packageName(folder)) throw new Error("Unexpected package name: " + name);
  return name;
});
const selected = process.argv.slice(2).filter((arg) => arg !== "--dry-run");
if (selected.some((name) => !names.includes(name))) throw new Error("Unknown release package");
for (const name of selected.length ? selected : names) {
  execFileSync(
    "npm",
    [
      "trust",
      "github",
      name,
      "--registry=https://registry.npmjs.org/",
      "--file=release-packages.yml",
      "--repo=ali-master/sync-store",
      "--env=npm-production",
      "--allow-publish",
      ...(dry ? ["--dry-run"] : []),
    ],
    { stdio: "inherit" },
  );
}
