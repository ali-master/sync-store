import { expect, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import { SyncStore } from "../../../../packages/client-sdk/src";

async function until(check: () => boolean) {
  const end = Date.now() + 6000;
  while (!check() && Date.now() < end) await Bun.sleep(10);
  expect(check()).toBe(true);
}

test("actual socket replaces rejected and expiring credentials, resumes cursor, and suspends retries offline", async () => {
  const http = createServer();
  const io = new Server(http, { transports: ["websocket"] });
  const ns = io.of("/sync");
  const authentications: string[] = [];
  let snapshots = 0,
    deltas = 0,
    writes = 0;
  ns.use((socket, next) => {
    const token = socket.handshake.auth.apiKey;
    authentications.push(token);
    next(token === "ss_session.1" ? Error("Unauthorized") : undefined);
  });
  ns.on("connection", (socket) => {
    socket.on("sync:getAll", (_args, ack) => {
      snapshots++;
      ack({ type: "response", items: [], cursor: "checkpoint" });
    });
    socket.on("sync:changes", (args, ack) => {
      if (args.cursor === "checkpoint") deltas++;
      ack({
        type: "response",
        page: { cursor: "checkpoint", hasMore: false, reset: false, changes: [] },
      });
    });
    socket.on("sync:subscribe", (_args, ack) => ack({ type: "response" }));
    socket.on("sync:set", (args, ack) => {
      if (args.key === "offline" && args.value === false) writes++;
      ack({ type: "response" });
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  let online = true,
    issued = 0;
  const listeners = new Set<(online: boolean) => void>();
  const network = (value: boolean) => {
    online = value;
    for (const listener of listeners) listener(value);
  };
  let client: SyncStore | undefined;
  try {
    const connection = await SyncStore.connect({
      serverUrl: "http://127.0.0.1:" + (http.address() as AddressInfo).port,
      mode: "websocket",
      connectivity: {
        isOnline: () => online,
        subscribe: (fn) => {
          listeners.add(fn);
          return () => {
            listeners.delete(fn);
          };
        },
      },
      session: async () => ({
        token: "ss_session." + ++issued,
        userId: "alice",
        branch: "main",
        cacheScope: "f".repeat(64),
        expiresAt: Date.now() + (issued === 2 ? 500 : 60_000),
      }),
    });
    client = connection.storage;
    await until(
      () => authentications.includes("ss_session.3") && deltas === 1 && client!.getStatus().ready,
    );
    expect(authentications).toEqual(["ss_session.1", "ss_session.2", "ss_session.3"]);
    expect(snapshots).toBe(1);
    network(false);
    await until(() => ns.sockets.size === 0);
    await client.setItem("offline", false);
    expect(writes).toBe(0);
    expect(authentications).toHaveLength(3);
    network(true);
    network(true);
    await until(() => client!.getStatus().ready && deltas === 2);
    expect(writes).toBe(1);
    expect(authentications).toHaveLength(4);
    expect(snapshots).toBe(1);
    // Server-initiated disconnects do not get Socket.IO's built-in retries.
    ns.disconnectSockets(true);
    await until(() => deltas === 3 && client!.getStatus().ready);
    expect(authentications).toHaveLength(5);
    expect(writes).toBe(1);
  } finally {
    client?.destroy();
    await io.close();
  }
}, 12000);
