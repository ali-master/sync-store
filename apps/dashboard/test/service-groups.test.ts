import { expect, test } from "bun:test";
import { groupFor, groups, matchesService } from "../src/lib/service-groups";
import { pages } from "../../docs/content/docs/meta.json";
test("the console has a searchable manifest, example and guide for each enterprise service", async () => {
  const names = groups.flatMap((g) => g.services);
  expect(names).toHaveLength(30);
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) {
    const root = new URL("../../../packages/" + name + "/", import.meta.url);
    const pkg = await Bun.file(new URL("package.json", root)).json();
    expect(matchesService(name, pkg.name)).toBe(true);
    expect(matchesService(name, groupFor(name)!.title)).toBe(true);
    expect(pages).toContain("guides/" + name);
    const guide = await Bun.file(new URL("README.md", root)).text();
    expect(guide.split("```ts\n")[1]?.split("```")[0]).toContain("serverUrl");
  }
});
