import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../out/", import.meta.url));
const read = (file) => readFileSync(output + file, "utf8");
const index = JSON.parse(read("api/search.json"));
const routes = new Set(index.internalDocumentIDStore.internalIdToId.map((id) => id.split("#")[0]));
const pages = readdirSync(output, { recursive: true }).filter((file) =>
  /^docs(\/.*)?\.html$/.test(file),
);
assert.ok(pages.includes("docs.html") && pages.includes("docs/getting-started.html"));
assert.ok(
  read("index.html").includes(
    new URL("/brand/social-preview.png", process.env.SITE_URL || "https://sync-store.usestrict.dev")
      .href,
  ),
);
assert.ok(read("404.html").length);
for (const file of pages) {
  const route = "/" + file.slice(0, -5);
  assert.ok(routes.has(route), "Missing search results for " + route);
  const image = readFileSync(output + route.replace(/^\/docs/, "docs-og") + "/image.png");
  assert.ok(image.subarray(1, 4).toString() === "PNG", "Missing social image for " + route);
}
console.log("Verified", pages.length, "documentation pages, search and social images");
