import { expect, test } from "bun:test";
import { graphWindow } from "../src/lib/flag-history";

test("graph follows old checkouts and preserves the newest-first log", () => {
  const log = Array.from({ length: 50 }, (_, i) => ({ version: 49 - i }));
  expect(graphWindow(log, 38)).toEqual(log.slice(0, 12).reverse());
  expect(graphWindow(log, 23)[6].version).toBe(23);
  expect(graphWindow(log, 0)[0].version).toBe(0);
  expect(graphWindow([{ version: 0 }], 0)).toEqual([{ version: 0 }]);
  expect(log[0].version).toBe(49);
});
