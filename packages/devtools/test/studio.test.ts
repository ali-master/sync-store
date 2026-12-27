import { expect, test } from "bun:test";
import { SyncStore } from "@usex/sync-store-sdk";
import { MockLanguageModelV4 } from "ai/test";
import { askDebugger } from "../src/ai";
import {
  createDevtools,
  annotate,
  parseTrace,
  serializeTrace,
  compareSessions,
  diagnose,
  lineage,
  convergence,
  flamegraph,
  simulate,
  scenarios,
  fork,
  generateTest,
  redact,
  monitor,
  type Trace,
  type TraceEvent,
} from "../src";
import { query, inspectJSON, propertyHistory } from "../src/inspector";
import { watchTabs, publishTab } from "../src/tabs";

const state = {
  client: "Private writer",
  state: "synced" as const,
  connected: true,
  pending: 0,
  acknowledgedAt: null,
};
const replica = { ...state, client: "Replica" };
const initial = [state, replica];
const local = (id: number, value: unknown, client = state.client): TraceEvent => ({
  ...state,
  id,
  at: id * 100,
  client,
  kind: "local",
  key: "Private name",
  payload: { before: '{"counter":"old"}', after: JSON.stringify(value) },
  bytes: 15,
});
const trace: Trace = {
  initial,
  events: [
    local(1, { counter: 1, a: 2, b: 2 }),
    local(2, { counter: 2, token: "Private data" }, replica.client),
  ],
};

test("portable files redact free text, reject malformed references and preserve explicitly private notes", () => {
  const t = annotate(trace, 1, "Private note");
  const text = serializeTrace(t);
  expect(text).not.toContain("Private");
  expect(parseTrace(text).events[0].key).toBe(parseTrace(text).events[1].key);
  expect(parseTrace(serializeTrace(t, { includePrivate: true }))).toEqual(t);
  expect(() => parseTrace('{"format":"other"}')).toThrow();
  expect(() => serializeTrace({ ...trace, events: [trace.events[0], trace.events[0]] })).toThrow();
  expect(() => serializeTrace({ ...trace, initial: [state] })).toThrow();
  expect(compareSessions(t, { initial, events: [] })).toEqual([
    { kind: "local", left: 2, right: 0, delta: -2 },
  ]);
});
test("JSON inspector supports safe paths, field sizes, duplicate values, schema and property history", () => {
  const rows = inspectJSON(trace.events[0]);
  expect(rows.find((r) => r.path === "$.counter")?.change).toBe("type");
  expect(rows.find((r) => r.path === "$.b")?.duplicateOf).toBe("$.a");
  expect(propertyHistory(trace, "Private name", "$.counter").map((r) => r.after)).toEqual([1, 2]);
  expect(query({ items: [{ v: 0 }, { v: false }] }, "$.items[*].v")).toEqual([0, false]);
  expect(() => query({}, "$[?(@.name)]")).toThrow();
  expect(diagnose(trace).findings[0].cause).toBe("Schema drift");
});
test("lineage follows matching revisions, separate from same-key observations", () => {
  const events: TraceEvent[] = [
    { ...local(1, 1), kind: "queued", write: "w" },
    {
      ...local(2, 1),
      kind: "request",
      write: "w",
      durationMs: 42,
      statusCode: 403,
      success: false,
    },
    { ...local(3, 1), kind: "received", client: replica.client, revision: "r" },
    { ...local(4, 1), kind: "ack", write: "w", revision: "r" },
    local(5, 2, "Replica"),
  ];
  expect(lineage({ initial, events }, 1).map((e) => e.evidence)).toEqual([
    "linked",
    "linked",
    "linked",
    "linked",
    "same key",
  ]);
  expect(convergence({ initial, events: events.slice(0, 4) }, "Private name").status).toBe(
    "same observed revision",
  );
  expect(convergence({ initial, events }, "Private name").status).toBe("unknown");
  expect(flamegraph({ initial, events })[0].children[0].duration).toBe(42);
  expect(
    diagnose({ initial, events }, { durationMs: 40 }).findings.some(
      (f) => f.cause === "Access rejected",
    ),
  ).toBe(true);
  expect(diagnose({ initial, events }, { errors: 1, durationMs: 40 }).overBudget).toBe(true);
});
test("seeded simulations handle partitions, quotas, delay, duplicate delivery, loss and clock skew", () => {
  for (const config of Object.values(scenarios))
    expect(simulate(trace, config)).toEqual(simulate(trace, config));
  expect(simulate(trace, { loss: 1 }).pending.length).toBe(2);
  expect(simulate(trace, { partition: [replica.client] }).pending.length).toBe(1);
  expect(simulate(trace, { quotaBytes: 0 }).log[0].step).toBe("quota rejected");
  expect(
    simulate(trace, { duplicate: 1 }).log.filter((r) => r.step === "duplicate ignored"),
  ).toHaveLength(2);
  expect(simulate(trace, { latencyMs: 150 }).clock).toBe(250);
  expect(simulate(trace, { skewMs: { Replica: -500 } }).values["Private name"].counter).toBe(1);
  expect(simulate(trace, { policy: "merge" }).values["Private name"].a).toBe(2);
  expect(simulate(trace, { policy: "first" }).values["Private name"].counter).toBe(1);
  expect(simulate(trace, { crashAt: 1, offlineUntil: 1 }).pending).toHaveLength(0);
  expect(simulate(trace, { reconnects: 4 }).log.filter((r) => r.step === "reconnect")).toHaveLength(
    4,
  );
  expect(() => simulate(trace, { loss: 2 })).toThrow();
});
test("fault controls validate the same bounds as the lab and release quota on delivery", () => {
  for (const faults of [
    { crashAt: 0 },
    { reconnects: 101 },
    { quotaBytes: -1 },
    { offlineUntil: 0.5 },
  ])
    expect(() => simulate(trace, faults)).toThrow();
  expect(simulate(trace, { quotaBytes: 15 }).log.some((e) => e.step === "quota rejected")).toBe(
    false,
  );
  expect(
    simulate(trace, { quotaBytes: 15, latencyMs: 200 }).log.some(
      (e) => e.step === "quota rejected",
    ),
  ).toBe(true);
});
test("branches and breakpoint continuations never mutate an original trace", () => {
  const saved = JSON.stringify(trace);
  const alternative = fork(trace, 1, [local(3, "forked")]);
  expect(simulate(alternative).values["Private name"]).toBe("forked");
  expect(simulate(trace, {}, 2, { kind: "local" }).stoppedAt).toBe(1);
  expect(simulate(trace, {}, 2, { kind: "local" }, 1).stoppedAt).toBe(2);
  expect(simulate(trace, { loss: 1 }, 2, { retryAbove: 0 }).stoppedAt).toBe(1);
  alternative.initial[0].pending = 500;
  alternative.events[0].payload!.after = "false";
  expect(() => fork(trace, 1, [local(1, "duplicate")])).toThrow();
  expect(() => fork(trace, 1, [local(2, "foreign", "Unknown")])).toThrow();
  expect(JSON.stringify(trace)).toBe(saved);
  for (const name of ["bun", "vitest", "jest", "playwright"] as const)
    expect(generateTest(trace, name)).not.toContain("Private");
});
test("instrumented client reports subscriptions and outbox, alerts and bounded opt-in values", async () => {
  const client = new SyncStore({
    mode: "http",
    autoConnect: false,
    userId: "local",
    namespace: crypto.randomUUID(),
  });
  const tools = createDevtools({ writer: client }, { captureValues: true });
  const alerts: string[] = [];
  const stop = monitor(tools, { bytes: 1 }, (f) => alerts.push(f.cause));
  try {
    const release = client.retainSubscription("Private key", () => {});
    await client.setItem("Private key", { active: false });
    expect(tools.resources()[0].subscriptions[0].leases).toBe(1);
    expect(tools.resources()[0].outbox[0].key).toBe("key-1");
    expect(alerts).toContain("Payload budget exceeded");
    expect(tools.snapshot().events.at(-1)?.payload?.after).toContain("active");
    release();
    expect(tools.resources()[0].subscriptions).toHaveLength(0);
    await client.setItem("large", "x".repeat(34000));
    expect(tools.snapshot().events.at(-1)?.payload).toBeUndefined();
  } finally {
    stop();
    tools.dispose();
    client.destroy();
  }
});
test("AI requires affirmative consent, omits private data and returns only valid references", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: async (args) => {
      expect(JSON.stringify(args.prompt)).not.toContain("Private");
      return {
        content: [{ type: "text", text: "See #1 and #999" }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
  await expect(askDebugger(trace, "why?", { consent: false, model })).rejects.toThrow("consent");
  expect((await askDebugger(trace, "why?", { consent: true, model })).evidence).toEqual([1]);
});
test("cross-tab channel sends only redacted snapshots and detaches", async () => {
  const channel = crypto.randomUUID();
  const { promise, resolve } = Promise.withResolvers<Trace>();
  const stop = watchTabs(channel, (_, t) => {
    if (t) resolve(t);
  });
  const close = publishTab(
    { snapshot: () => trace, subscribe: () => () => {}, dispose() {}, resources: () => [] },
    channel,
  );
  try {
    expect(JSON.stringify(await promise)).not.toContain("Private");
  } finally {
    stop();
    close();
  }
  expect(redact(trace).events[0].payload).toBeUndefined();
});
