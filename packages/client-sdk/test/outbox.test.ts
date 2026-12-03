import { expect, test } from "bun:test";
import { SyncStore } from "../src/remote-storage";
import { DataStorage } from "../src/utils/storage";

test("restored duplicate writes and clears protect keys until their final acknowledgement", async () => {
  const userId = crypto.randomUUID();
  const namespace = "restored";
  const outbox = new DataStorage({ namespace: `${namespace}:outbox:${userId}` });
  outbox.setItem("pending", [
    { method: "clear", args: [], timestamp: 1 },
    { method: "clear", args: [], timestamp: 2 },
    { method: "setItem", args: ["draft", 1], timestamp: 3 },
    { method: "removeItem", args: ["draft"], timestamp: 4 },
  ]);
  const client = new SyncStore({
    namespace,
    userId,
    autoConnect: false,
    storage: { adapter: (outbox as any).storage },
  });
  const internal = client as any;
  internal.transport.destroy();
  let allowed = 1;
  const acknowledge = async () => ({ success: allowed-- > 0, error: "interrupted" });
  internal.transport = {
    isConnected: () => true,
    clear: acknowledge,
    setItem: acknowledge,
    removeItem: acknowledge,
    destroy() {},
    disconnect() {},
  };
  async function deliver(key: string) {
    await internal.handleRemoteUpdate({ key, value: true, timestamp: 5, source: "remote" });
    return client.getItem(key);
  }
  try {
    await expect(client.flush()).rejects.toThrow("interrupted");
    expect(await deliver("other")).toBeNull();
    allowed = 2;
    await expect(client.flush()).rejects.toThrow("interrupted");
    expect(await deliver("other")).toBe(true);
    expect(await deliver("draft")).toBeNull();
    allowed = 1;
    await client.flush();
    expect(await deliver("draft")).toBe(true);
    expect(client.getStatus().pendingCount).toBe(0);
  } finally {
    client.destroy();
  }
});

test("an unacknowledged write retains its request ID on retry", async () => {
  const client = new SyncStore({ userId: crypto.randomUUID(), autoConnect: false });
  const internal = client as any;
  const ids: string[] = [];
  const original = internal.transport;
  internal.transport = {
    isConnected: () => true,
    setItem: async (...args: any[]) => {
      ids.push(args[5]);
      return { success: ids.length > 1, error: "lost acknowledgement" };
    },
    destroy() {},
    disconnect() {},
  };
  try {
    await expect(client.setItem("key", false)).rejects.toThrow("lost acknowledgement");
    expect(internal.outbox.getItem("pending")[0].requestId).toBe(ids[0]);
    await internal.processSyncQueue();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).toBeTruthy();
    expect(internal.syncQueue).toHaveLength(0);
  } finally {
    client.destroy();
    original.destroy();
  }
});

test("outbox duplicates and delayed versions cannot resurrect a removed value", async () => {
  const client = new SyncStore({ userId: crypto.randomUUID(), autoConnect: false });
  const internal = client as any;
  const event = { key: "item", recordId: "record", timestamp: 100, source: "remote" };
  let changes = 0;
  client.on("change", () => {
    changes++;
  });
  try {
    await internal.handleRemoteUpdate({ ...event, type: "sync", value: false, version: 1 });
    await internal.handleRemoteUpdate({ ...event, type: "sync", value: false, version: 1 });
    expect(changes).toBe(1);
    await internal.handleRemoteRemove({ ...event, type: "remove", version: 2 });
    await internal.handleRemoteUpdate({ ...event, type: "sync", value: "stale", version: 1 });
    expect(client.getItem("item")).toBe(null);
    expect(changes).toBe(2);
    await internal.handleRemoteUpdate({ ...event, type: "sync", value: 0, version: 3 });
    expect(client.getItem("item")).toBe(0);
  } finally {
    client.destroy();
  }
});

test("unsupported options fail explicitly for JavaScript consumers", () => {
  for (const config of [
    { debug: {} },
    { network: {} },
    { storage: { encryptionKey: "secret" } },
    { storage: { compressionEnabled: true } },
    { storage: { cleanupStrategy: "fifo" } },
    { storage: { maxItemSize: 1 } },
    { conflict: { mergeStrategy: "custom" } },
  ]) {
    expect(
      () => new SyncStore({ userId: "test", autoConnect: false, ...config } as any),
    ).toThrow("Unsupported SDK option");
  }
});
