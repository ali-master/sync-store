import { expect, test } from "bun:test";
import { CollaborativeDocument } from "../src";
import { SyncStore } from "../../client-sdk/src";

const url = process.env.API_TEST_URL,
  apiKey = process.env.API_TEST_KEY;
async function until(check: () => boolean) {
  const end = Date.now() + 8000;
  while (!check() && Date.now() < end) await Bun.sleep(20);
  expect(check()).toBe(true);
}

test.skipIf(!url || !apiKey)(
  "live HTTP and socket peers exchange immutable changes, converge after an offline fork and restore on reopen",
  async () => {
    const userId = "collab-live-" + crypto.randomUUID();
    const options = { serverUrl: url!, apiKey: apiKey!, userId, autoConnect: false, timeout: 3000 };
    const http = new SyncStore({ ...options, mode: "http" });
    const socket = new SyncStore({ ...options, mode: "websocket" });
    const reopened = new SyncStore({ ...options, mode: "http" });
    const errors: Error[] = [];
    const onError = (err: Error) => {
      errors.push(err);
    };
    type Meeting = { title: string; notes: string; owner: string };
    // Exercise the longest supported document prefix and encoded slash routing through Fastify.
    const id = "d".repeat(64);
    const a = new CollaborativeDocument<Meeting>(http, id, onError);
    const b = new CollaborativeDocument<Meeting>(socket, id, onError);
    try {
      await Promise.all([http.ready(), socket.ready()]);
      await b.change((d) => {
        d.title = "live socket";
      });
      await until(() => a.value.title === "live socket");
      socket.disconnect();
      await Promise.all([
        a.change((d) => {
          d.owner = "HTTP";
        }),
        b.change((d) => {
          d.notes = "offline";
        }),
      ]);
      expect(socket.getStatus().pendingCount).toBe(1);
      await socket.ready();
      await until(() => a.value.notes === "offline" && b.value.owner === "HTTP");
      expect(a.value).toEqual(b.value);
      expect(a.value).toEqual({ title: "live socket", owner: "HTTP", notes: "offline" });
      const doc = new CollaborativeDocument<Meeting>(reopened, id, onError);
      try {
        await reopened.ready();
        expect(doc.value).toEqual(a.value);
        expect(
          reopened.getAllKeys().filter((key) => key.startsWith("collab/" + id + "/")),
        ).toHaveLength(3);
        expect(errors).toEqual([]);
      } finally {
        doc.close();
      }
    } finally {
      a.close();
      b.close();
      http.destroy();
      socket.destroy();
      reopened.destroy();
    }
  },
  25000,
);
