import { test, expect } from "bun:test";
import { createEmulator } from "../src";
test("offline faults, one-shot failures and isolated snapshots", () => {
  const app = createEmulator();
  app.send("jobs", 1);
  app.update("sum", () => 5);
  app.put("theme", "dark");
  const saved = app.snapshot();
  app.offline(true);
  expect(() => app.receive("jobs")).toThrow("Offline");
  app.offline(false);
  app.failNext();
  expect(() => app.get("theme")).toThrow("failure");
  expect(app.receive("jobs")).toBe(1);
  const restored = createEmulator(saved);
  expect(restored.receive("jobs")).toBe(1);
  expect(restored.update("sum", (n) => Number(n) + 1)).toBe(6);
});
test("restoring fixtures does not retain previous keys or share references", () => {
  const app = createEmulator();
  app.put("old", true);
  const fixture = { kv: [], queues: [["new", [1]] as [string, number[]]], objects: [] };
  app.restore(fixture);
  fixture.queues[0][1].push(2);
  expect(app.get("old")).toBeUndefined();
  expect(app.receive("new")).toBe(1);
  expect(app.receive("new")).toBeUndefined();
  expect(() => app.failNext(-1)).toThrow();
});
