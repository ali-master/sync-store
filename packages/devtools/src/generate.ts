import type { Trace } from "./model";
import { redact } from "./replay";
import { simulate } from "./simulation";

export type Runner = "bun" | "vitest" | "jest" | "playwright";
const imports = {
  bun: "bun:test",
  vitest: "vitest",
  jest: "@jest/globals",
  playwright: "@playwright/test",
};
export function generateTest(trace: Trace, runner: Runner = "bun") {
  const fixture = redact(trace);
  const result = simulate(fixture);
  const outcomes = result.log.map((e) => [e.id, e.step]);
  return `import { test, expect } from "${imports[runner]}";
import { simulate } from "@usex/sync-store-devtools/simulation";

test("replays the recorded write order in isolation", () => {
  const result = simulate(${JSON.stringify(fixture)} as const);
  expect(result.log.map(e => [e.id, e.step])).toEqual(${JSON.stringify(outcomes)});
  expect(result.pending.map(e => e.id)).toEqual(${JSON.stringify(result.pending.map((e) => e.id))});
});
`;
}
