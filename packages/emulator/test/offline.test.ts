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
