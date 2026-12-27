import { expect, test } from "bun:test";
import { diffHTML, highlight, json } from "../src/ui/json";

test("JSON tokens preserve source spelling and escape hostile or incomplete input", () => {
  const source = String.raw`{"q\\\"x" : "x<svg/onload=alert(1)>", "b":false,"n":-1.6e+3,"v":null}`;
  const html = highlight(source);
  for (const type of ["key", "string", "mark", "boolean", "null", "number"])
    expect(html).toContain("jx-" + type);
  expect(html).toContain("-1.6e+3");
  expect(html).not.toContain("<svg");
  expect(highlight('{"key": "</span><img src=x>')).not.toContain("<img");
  expect(json({ key: "&" })).toContain("&amp;");
});
test("aligned fields distinguish absence, falsey data, array indices and type changes", () => {
  const left = JSON.parse('{"__proto__":false,"b":[0,null],"v":true,"empty":""}');
  const right = JSON.parse('{"empty":"","b":[0,null,false],"v":"true"}');
  const html = diffHTML(left, right, "view");
  expect(html).toContain("+1 added");
  expect(html).toContain("−1 removed");
  expect(html).toContain("~1 changed");
  expect(html.match(/jx-pair jx-same/g)).toHaveLength(3);
  expect(html).toContain("[2]");
  expect(diffHTML(false, undefined, "view")).toContain("−1 removed");
  expect(diffHTML(undefined, null, "view")).toContain("+1 added");
  expect(diffHTML({ a: [], b: {} }, { b: {}, a: [] }, "view")).toContain("No changes");
});
test("diff escapes names, values, controls and version labels", () => {
  const attack = '"><img src=x onerror=alert(1)>';
  const html = diffHTML({ [attack]: attack }, null, attack, [attack, attack]);
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;img");
});

test("string comparisons emphasize the edited span without splitting emoji or interpreting markup", () => {
  const html = diffHTML("🪐/old/x", "🪐/<new>/x", "layout");
  expect(html).toContain("🪐/<mark>old</mark>/x");
  expect(html).toContain("🪐/<mark>&lt;new&gt;</mark>/x");
});
