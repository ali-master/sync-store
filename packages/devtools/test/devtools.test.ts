import { expect, test } from "bun:test";
import { SyncStore } from "@usex/sync-store-sdk";
import { createDevtools, createDevtoolsHandler, renderReport } from "../src";

function offline() {
  return new SyncStore({
    userId: "private-user",
    apiKey: "private-token",
    autoConnect: false,
    mode: "http",
    namespace: crypto.randomUUID(),
  });
}

test("records SDK outbox changes without payloads, keys, metadata or error messages", async () => {
  const client = offline();
  const tools = createDevtools({ Writer: client });
  try {
    let calls = 0;
    const stop = tools.subscribe(() => calls++);
    await client.setItem("private-key", { token: "private-value" }, { tag: "private-tag" });
    stop();
    const seen = calls;
    expect(seen).toBeGreaterThan(0);
    await client.emit("error", {
      type: "server",
      message: "private-message",
      error: new Error("private-cause"),
    });
    expect(calls).toBe(seen);
    const trace = tools.snapshot();
    expect(trace.events.find((e) => e.kind === "local")).toMatchObject({
      key: "key-1",
      before: "null",
      after: "object",
      pending: 1,
      connected: false,
    });
    expect(trace.events.at(-1)?.kind).toBe("error");
    expect(JSON.stringify(trace)).not.toContain("private-");
    expect(renderReport(trace)).not.toContain("private-");
    tools.dispose();
    tools.dispose();
    await client.setItem("private-key", false);
    expect(tools.snapshot()).toEqual(trace);
    expect(client.getItem("private-key")).toBe(false);
  } finally {
    tools.dispose();
    client.destroy();
  }
});

test("rollover preserves quiet clients, stable snapshots and shared key aliases", async () => {
  const a = offline(),
    b = offline();
  const tools = createDevtools({ A: a, B: b }, { limit: 2 });
  try {
    await a.setItem("draft", 0);
    const before = tools.snapshot();
    await b.emit("change", {
      key: "draft",
      oldValue: null,
      newValue: 0,
      source: "remote",
      timestamp: 1,
    });
    await b.emit("disconnect", { reason: "sensitive" });
    const after = tools.snapshot();
    expect(after.initial[0].pending).toBe(1);
    expect(after.events.map((e) => e.kind)).toEqual(["remote", "disconnect"]);
    expect(after.events[0].key).toBe(before.events.at(-1)?.key);
    expect(before.events.at(-1)?.kind).toBe("local");
    expect(after.events[0].after).toBe("number");
    expect(JSON.stringify(after)).not.toContain("sensitive");
  } finally {
    tools.dispose();
    a.destroy();
    b.destroy();
  }
});

test("handler requires authorization, negotiates JSON and escapes opted-in key names", async () => {
  const client = offline();
  const tools = createDevtools({ "<Writer>": client }, { showKeys: true });
  const handler = createDevtoolsHandler(
    tools,
    async (req) => req.headers.get("Authorization") === "allowed",
  );
  const url = "https://example.test/trace";
  const headers = { Authorization: "allowed" };
  try {
    await client.setItem("<script>alert(1)</script>", [false]);
    expect((await handler(new Request(url))).status).toBe(403);
    expect((await handler(new Request(url, { headers, method: "POST" }))).status).toBe(405);
    const res = await handler(new Request(url, { headers }));
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;Writer&gt;");
    const json = await handler(
      new Request(url, { headers: { ...headers, Accept: "application/json" } }),
    );
    expect(await json.json()).toEqual(tools.snapshot());
  } finally {
    tools.dispose();
    client.destroy();
  }
});

test("rejects empty client sets and invalid limits", () => {
  expect(() => createDevtools({})).toThrow();
  for (const limit of [0, -1, 1.2, Infinity, 5001])
    expect(() => createDevtools({}, { limit })).toThrow(RangeError);
});

test("an HTTP acknowledgement drains the observed queue without replaying the write", async () => {
  let writes = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname.endsWith("/keys")) return Response.json([]);
      if (request.method === "PUT") {
        writes++;
        return Response.json({ id: "server-record", version: 3, value: false });
      }
      return Response.json([{ key: "draft", value: false }]);
    },
  });
  const client = new SyncStore({
    userId: "test",
    serverUrl: server.url.href,
    mode: "http",
    autoConnect: false,
    namespace: crypto.randomUUID(),
    reconnection: false,
  });
  const tools = createDevtools({ Writer: client });
  try {
    await client.setItem("draft", false);
    expect(tools.snapshot().events.at(-1)?.pending).toBe(1);
    await client.connect();
    const trace = tools.snapshot();
    expect(trace.events.at(-1)).toMatchObject({ connected: true, state: "synced", pending: 0 });
    expect(trace.events.at(-1)?.acknowledgedAt).toBeNumber();
    const queued = trace.events.find((event) => event.kind === "queued");
    expect(queued?.write).toBeDefined();
    expect(
      trace.events.some(
        (event) =>
          event.kind === "request" && event.protocol === "http" && event.statusCode === 200,
      ),
    ).toBe(true);
    const ack = trace.events.find((event) => event.kind === "ack");
    expect(ack?.write).toBe(queued?.write);
    expect(ack?.revision).toMatch(/^revision-/);
    expect(JSON.stringify(trace)).not.toContain("server-record");
    renderReport(trace);
    expect(writes).toBe(1);
  } finally {
    tools.dispose();
    client.destroy();
    server.stop(true);
  }
});

test("repeated keys keep one alias throughout a rolling window", async () => {
  const client = offline();
  const tools = createDevtools({ Writer: client }, { limit: 3 });
  try {
    for (const key of ["a", "b", "a", "c", "d", "a"]) {
      await client.emit("change", {
        source: "remote",
        key,
        oldValue: null,
        newValue: true,
        timestamp: Date.now(),
      });
    }
    expect(tools.snapshot().events.map((e) => e.key)).toEqual(["key-3", "key-4", "key-1"]);
  } finally {
    tools.dispose();
    client.destroy();
  }
});
