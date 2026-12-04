import { expect, test } from "bun:test";
import { SyncStore, type ConnectivitySignal } from "../src";

function reachability(initial: boolean) {
  let online = initial;
  const listeners = new Set<(value: boolean) => void>();
  const signal: ConnectivitySignal = {
    isOnline: () => online,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    signal,
    listeners,
    change(value: boolean) {
      online = value;
      for (const listener of listeners) listener(value);
    },
  };
}

async function until(predicate: () => boolean) {
  const end = Date.now() + 2000;
  while (!predicate() && Date.now() < end) await Bun.sleep(3);
  expect(predicate()).toBe(true);
}

test("offline startup queues locally, one reconnect drains the queue after the API recovers", async () => {
  const network = reachability(false);
  let requests = 0,
    handshakes = 0,
    writes = 0,
    value: any;
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      requests++;
      const path = new URL(req.url).pathname;
      if (path.endsWith("/keys")) {
        handshakes++;
        if (handshakes === 1) return Response.json({ message: "unavailable" }, { status: 503 });
        return Response.json([]);
      }
      if (req.method === "PUT") {
        writes++;
        value = (await req.json()).value;
        return Response.json({ value });
      }
      return Response.json([{ key: "draft", value }]);
    },
  });
  const client = new SyncStore({
    serverUrl: server.url.href,
    userId: "u",
    mode: "http",
    connectivity: network.signal,
    retry: { maxAttempts: 4, backoffStrategy: "linear", baseDelay: 3, maxDelay: 10 },
  });
  const attempts: number[] = [];
  let online = 0,
    offline = 0,
    restored = 0;
  const unsubscribe = client.on("online", (e) => {
    if (e.isOnline) online++;
  });
  client.on("offline", (e) => {
    if (!e.isOnline) offline++;
  });
  client.on("reconnect-attempt", (e) => {
    attempts.push(e.attempt);
  });
  client.on("reconnect", () => {
    restored++;
  });
  try {
    await client.setItem("draft", false);
    await expect(client.ready()).rejects.toThrow("offline");
    expect(client.getItem("draft")).toBe(false);
    expect(client.getConnectionInfo().isOnline).toBe(false);
    expect(requests).toBe(0);
    network.change(true);
    network.change(true);
    await until(() => client.getStatus().ready);
    expect(attempts).toEqual([1, 2]);
    expect(client.getStatus().pendingCount).toBe(0);
    expect(writes).toBe(1);
    expect(online).toBe(1);
    unsubscribe();
    network.change(false);
    expect(client.getStatus().ready).toBe(false);
    const total = requests;
    await expect(client.getHistory("draft")).rejects.toThrow("offline");
    await Bun.sleep(15);
    expect(requests).toBe(total);
    network.change(true);
    await until(() => restored === 1);
    expect(online).toBe(1);
    expect(offline).toBe(1);
    client.disconnect();
    network.change(false);
    network.change(true);
    await Bun.sleep(15);
    expect(restored).toBe(1);
  } finally {
    client.destroy();
    server.stop(true);
  }
  expect(network.listeners.size).toBe(0);
});

test("cancelled handshakes cannot resurrect a disconnected client", async () => {
  const network = reachability(true);
  let hit = false;
  const pending = Promise.withResolvers<Response>();
  const server = Bun.serve({
    port: 0,
    fetch: () => {
      hit = true;
      return pending.promise;
    },
  });
  const client = new SyncStore({
    serverUrl: server.url.href,
    userId: "u",
    mode: "http",
    autoConnect: false,
    connectivity: network.signal,
  });
  try {
    const ready = client.ready();
    await until(() => hit);
    network.change(false);
    await expect(ready).rejects.toThrow();
    pending.resolve(Response.json([]));
    expect(client.getStatus().state).toBe("offline");
    expect(client.isConnected()).toBe(false);
  } finally {
    pending.resolve(Response.json([]));
    client.destroy();
    server.stop(true);
  }
});

test.each(["websocket", "auto", "encrypted"] as const)(
  "%s never starts I/O when explicitly offline",
  async (mode) => {
    const network = reachability(false);
    const client = new SyncStore({
      serverUrl: "https://offline.invalid",
      userId: "u",
      connectivity: network.signal,
      mode: mode === "encrypted" ? "http" : mode,
      ...(mode === "encrypted" ? { postQuantumPublicKey: "invalid-if-used" } : {}),
    });
    try {
      await expect(client.ready()).rejects.toThrow("Network is offline");
      await expect(client.getHistory("k")).rejects.toThrow("Network is offline");
      expect(client.getStatus().state).toBe("offline");
    } finally {
      client.destroy();
    }
  },
);

test("mid-write interruption stays offline, emits one disconnect and retries the same request ID", async () => {
  const net = reachability(true);
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<Response>();
  const ids: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      if (req.method !== "PUT") return Response.json([]);
      ids.push(req.headers.get("idempotency-key")!);
      if (ids.length === 1) {
        started.resolve();
        return delayed.promise;
      }
      return Response.json({});
    },
  });
  const client = new SyncStore({
    serverUrl: server.url.href,
    userId: "write",
    mode: "http",
    connectivity: net.signal,
    autoConnect: false,
  });
  let disconnects = 0;
  client.on("disconnect", ({ reason }) => {
    expect(reason).toBeTruthy();
    disconnects++;
  });
  try {
    await client.ready();
    const writing = client.setItem("draft", 1);
    await started.promise;
    net.change(false);
    net.change(false);
    await expect(writing).rejects.toThrow();
    expect(disconnects).toBe(1);
    expect(client.getStatus()).toMatchObject({
      state: "offline",
      ready: false,
      error: null,
      pendingCount: 1,
    });
    delayed.resolve(Response.json({}));
    net.change(true);
    await until(() => client.getStatus().ready);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  } finally {
    delayed.resolve(Response.json({}));
    client.destroy();
    server.stop(true);
  }
});

test("document subscription releases preserve other observers and explicit application subscriptions", async () => {
  const client = new SyncStore({ userId: "leases", mode: "http", autoConnect: false });
  const transport = (client as any).transport;
  const keys = transport.subscribedKeys as Set<string>;
  const release = client.retainSubscription("*", () => {});
  const releaseOther = client.retainSubscription("*", () => {});
  try {
    await client.subscribe(["*"]);
    await transport.subscribe(["*"]);
    await client.unsubscribe(["*"]);
    expect(keys.has("*")).toBe(true);
    release();
    release();
    expect(keys.has("*")).toBe(true);
    await client.subscribe(["*"]);
    releaseOther();
    expect(keys.has("*")).toBe(true);
    await client.unsubscribe(["*"]);
    expect(keys.size).toBe(0);
  } finally {
    client.destroy();
  }
});

test("configured telemetry defers uploads while explicitly offline", async () => {
  const net = reachability(false);
  let uploads = 0;
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      if (req.method === "POST") uploads++;
      return Response.json([]);
    },
  });
  const client = new SyncStore({
    serverUrl: server.url.href,
    userId: "analytics-test",
    autoConnect: false,
    connectivity: net.signal,
    analytics: {
      enabled: true,
      endpoint: server.url.href,
      trackPerformance: false,
      trackUsage: true,
      trackErrors: true,
      batchSize: 1,
      flushInterval: 5,
    },
  });
  try {
    await client.setItem("queued", 1);
    client.getItem("queued");
    await Bun.sleep(16);
    expect(uploads).toBe(0);
    net.change(true);
    await until(() => uploads > 0);
  } finally {
    client.destroy();
    server.stop(true);
  }
});
