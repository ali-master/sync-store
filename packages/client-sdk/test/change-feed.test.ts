import { expect, test } from "bun:test";
import { SyncStore } from "../src";
import { DataStorage } from "../src/utils/storage";

test("resume persisted cursor after reload, replay failed pages and snapshot on retention gaps", async () => {
  let snapshots = 0,
    fail = true,
    expired = false;
  const seen: string[] = [];
  const records = Array.from({ length: 200 }, (_, i) => ({
    key: "key/" + i,
    id: "r" + i,
    version: 1,
    value: "x".repeat(256),
    timestamp: 1,
  }));
  let snapshotBytes = 0,
    changeBytes = 0;
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.endsWith("/keys")) {
        expect(url.searchParams.get("limit")).toBe("0");
        return Response.json([]);
      }
      if (url.pathname.endsWith("/items")) {
        snapshots++;
        expect(url.searchParams.get("withCursor")).toBe("1");
        const data = JSON.stringify({
          items: expired ? [] : records,
          cursor: expired ? "reset" : "one",
        });
        snapshotBytes = Buffer.byteLength(data);
        return new Response(data);
      }
      const cursor = url.searchParams.get("cursor")!;
      seen.push(cursor);
      if (expired) return Response.json({ reset: true });
      if (cursor === "two" && fail)
        return Response.json({ message: "temporary failure" }, { status: 503 });
      const page =
        cursor === "one"
          ? {
              changes: [
                {
                  key: "key/1",
                  value: false,
                  version: 2,
                  recordId: "r1",
                  type: "sync",
                  timestamp: 2,
                },
              ],
              cursor: "two",
              hasMore: true,
              reset: false,
            }
          : {
              changes: [{ key: "key/2", recordId: "r2", version: 2, type: "remove", timestamp: 3 }],
              cursor: "three",
              hasMore: false,
              reset: false,
            };
      const data = JSON.stringify(page);
      changeBytes += Buffer.byteLength(data);
      return new Response(data);
    },
  });
  const adapter = (new DataStorage() as any).storage as Storage;
  const options = {
    userId: "reload",
    namespace: crypto.randomUUID(),
    mode: "http" as const,
    serverUrl: server.url.href,
    storage: { adapter },
    autoConnect: false,
    reconnection: false,
  };
  const old = new SyncStore(options);
  let live: SyncStore | undefined;
  try {
    await old.ready();
    expect(old.length).toBe(200);
    old.destroy();
    live = new SyncStore(options);
    await expect(live.ready()).rejects.toThrow("temporary failure");
    expect(live.getItem("key/1")).toBe(false);
    fail = false;
    await live.ready();
    expect(live.getAllKeys().includes("key/2")).toBe(false);
    expect(live.getAllKeys().includes("key/0")).toBe(true);
    expect(seen).toEqual(["one", "two", "two"]);
    expect(snapshots).toBe(1);
    expect(changeBytes).toBeLessThan(snapshotBytes / 100);
    live.disconnect();
    expired = true;
    await live.ready();
    expect(live.length).toBe(0);
    expect(snapshots).toBe(2);
  } finally {
    old.destroy();
    live?.destroy();
    server.stop(true);
  }
});
