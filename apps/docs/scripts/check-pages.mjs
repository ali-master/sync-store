import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../out/", import.meta.url));
const read = (file) => readFileSync(output + file, "utf8");
const home = read("index.html");
const index = JSON.parse(read("api/search.json"));
const routes = new Set(index.internalDocumentIDStore.internalIdToId.map((id) => id.split("#")[0]));
const source = fileURLToPath(new URL("../content/docs/", import.meta.url));
const pages = readdirSync(source, { recursive: true })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => "/docs/" + file.slice(0, -4))
  .map((route) => route.replace(/\/index$/, ""));
assert.ok(pages.includes("/docs") && pages.includes("/docs/getting-started"));
assert.ok(
  home.includes(
    new URL("/brand/social-preview.png", process.env.SITE_URL || "https://sync-store.usestrict.dev")
      .href,
  ),
);
assert.ok(read("404.html").length);
for (const route of pages) {
  assert.ok(home.includes(`href="${route}"`), "Missing homepage link for " + route);
  assert.ok(read(route.slice(1) + ".html").includes("<title>"), "Missing page title for " + route);
  assert.ok(routes.has(route), "Missing search results for " + route);
  const image = readFileSync(output + route.replace(/^\/docs/, "docs-og") + "/image.png");
  assert.ok(image.subarray(1, 4).toString() === "PNG", "Missing social image for " + route);
}
console.log("Verified", pages.length, "documentation pages, search and social images");
