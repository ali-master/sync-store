import { expect, test } from "bun:test";
import { SyncStore, type BrowserSession } from "../src";

function session(id: string): BrowserSession {
  return {
    token: "ss_session." + id,
    expiresAt: Date.now() + 60_000,
    userId: "alice",
    branch: "main",
    cacheScope: "a".repeat(64),
  };
}

test("concurrent HTTP history and mutation rejections share one renewal and preserve the write ID", async () => {
  const keys: string[] = [];
  let issued = 0,
    rejected = 0;
  const gate = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path.endsWith("/items") || path.endsWith("/keys")) return Response.json([]);
      if (req.method === "PUT") keys.push(req.headers.get("idempotency-key")!);
      if (req.headers.get("x-api-key") === "ss_session.1") {
        if (++rejected === 2) gate.resolve();
        return Response.json({ message: "expired" }, { status: 401 });
      }
      return Response.json(req.method === "PUT" ? {} : []);
    },
  });
  const conn = await SyncStore.connect({
    serverUrl: server.url.href,
    mode: "http",
    session: async () => {
      const id = ++issued;
      if (id > 1) await gate.promise;
      return session(String(id));
    },
  });
  try {
    await Promise.all([conn.storage.setItem("data", 1), conn.storage.getHistory("data")]);
    expect(issued).toBe(2);
    expect(keys.length).toBe(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(conn.storage.getStatus().pendingCount).toBe(0);
  } finally {
    gate.resolve();
    conn.storage.destroy();
    server.stop(true);
  }
});

test.each(["cacheScope", "userId", "branch"] as const)(
  "a changed %s stops delivery and retains the outbox",
  async (field) => {
    let issued = 0,
      wrongToken = false;
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        if (req.headers.get("x-api-key") === "ss_session.2") wrongToken = true;
        return req.method === "PUT"
          ? Response.json({ message: "expired" }, { status: 401 })
          : Response.json([]);
      },
    });
    const conn = await SyncStore.connect({
      serverUrl: server.url.href,
      mode: "http",
      session: async () =>
        ++issued === 1
          ? session("1")
          : { ...session("2"), [field]: field === "cacheScope" ? "b".repeat(64) : "other" },
    });
    try {
      await expect(conn.storage.setItem("draft", false)).rejects.toThrow("scope changed");
      expect(conn.storage.getStatus().pendingCount).toBe(1);
      expect(conn.storage.getItem("draft")).toBe(false);
      expect(wrongToken).toBe(false);
      expect(conn.storage.isConnected()).toBe(false);
    } finally {
      conn.storage.destroy();
      server.stop(true);
    }
  },
);

test("refresh ahead of expiration updates the deadline on the returned connection and stops on close", async () => {
  let issued = 0;
  const refreshed = Promise.withResolvers<void>();
  const server = Bun.serve({ port: 0, fetch: () => Response.json([]) });
  const conn = await SyncStore.connect({
    serverUrl: server.url.href,
    mode: "http",
    session: async () => {
      if (++issued > 1) refreshed.resolve();
      return { ...session(String(issued)), expiresAt: Date.now() + (issued === 1 ? 120 : 1500) };
    },
  });
  try {
    const initial = conn.expiresAt;
    await refreshed.promise;
    await Bun.sleep(1);
    expect(conn.expiresAt).toBeGreaterThan(initial);
    expect(issued).toBe(2);
  } finally {
    conn.storage.destroy();
    server.stop(true);
  }
});

test("manual renewal and offline startup never fetch another delegated token", async () => {
  let issued = 0;
  const provider = async () => {
    issued++;
    return session(String(issued));
  };
  await expect(
    SyncStore.connect({
      serverUrl: "https://offline.invalid",
      session: provider,
      connectivity: { isOnline: () => false, subscribe: () => () => {} },
    }),
  ).rejects.toThrow("offline");
  expect(issued).toBe(0);
  const server = Bun.serve({
    port: 0,
    fetch: (req) =>
      req.method === "PUT"
        ? Response.json({ message: "expired" }, { status: 401 })
        : Response.json([]),
  });
  const conn = await SyncStore.connect({
    serverUrl: server.url.href,
    mode: "http",
    autoRenew: false,
    session: provider,
  });
  try {
    await expect(conn.storage.setItem("draft", 1)).rejects.toThrow("expired");
    expect(issued).toBe(1);
  } finally {
    conn.storage.destroy();
    server.stop(true);
  }
});

test("going offline aborts initial session acquisition even if the provider later returns", async () => {
  let online = true,
    attempts = 0;
  let notify: ((value: boolean) => void) | undefined;
  let signal: AbortSignal | undefined;
  const provider = Promise.withResolvers<BrowserSession>();
  const pending = SyncStore.connect({
    serverUrl: "https://unused.invalid",
    mode: "http",
    connectivity: {
      isOnline: () => online,
      subscribe: (fn) => {
        notify = fn;
        return () => {
          notify = undefined;
        };
      },
    },
    session: async (abort) => {
      attempts++;
      signal = abort;
      return provider.promise;
    },
  });
  online = false;
  notify!(false);
  expect(signal?.aborted).toBe(true);
  await expect(pending).rejects.toThrow("Network is offline");
  provider.resolve(session("late"));
  expect(notify).toBeUndefined();
  expect(attempts).toBe(1);
});

test("offline aborts an uncooperative renewal and the next connection can acquire a fresh token", async () => {
  let online = true,
    issued = 0;
  let signal: AbortSignal | undefined;
  const listeners = new Set<(online: boolean) => void>();
  const network = (value: boolean) => {
    online = value;
    for (const listener of listeners) listener(value);
  };
  const started = Promise.withResolvers<void>(),
    late = Promise.withResolvers<BrowserSession>();
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      return req.url.includes("/history/") && req.headers.get("x-api-key") === "ss_session.1"
        ? Response.json({ message: "expired" }, { status: 401 })
        : Response.json([]);
    },
  });
  const conn = await SyncStore.connect({
    serverUrl: server.url.href,
    mode: "http",
    connectivity: {
      isOnline: () => online,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    },
    session: async (abort) => {
      if (++issued === 2) {
        signal = abort;
        started.resolve();
        return late.promise;
      }
      return session(String(issued));
    },
  });
  try {
    const history = conn.storage.getHistory("draft");
    await started.promise;
    network(false);
    expect(signal?.aborted).toBe(true);
    await expect(history).rejects.toThrow("interrupted");
    network(true);
    await conn.storage.ready();
    expect(await conn.storage.getHistory("draft")).toEqual([]);
    expect(issued).toBe(3);
    late.resolve({ ...session("late"), userId: "different" });
    await Bun.sleep(0);
    expect(conn.storage.isConnected()).toBe(true);
  } finally {
    conn.storage.destroy();
    late.resolve(session("late"));
    server.stop(true);
  }
});
