import "reflect-metadata";
import { expect, spyOn, test } from "bun:test";
import { io } from "socket.io-client";
import { HttpTransport, TransportMode } from "../../../../packages/client-sdk/src/advanced";
import { Database } from "../../src/modules/db/db.client";
import { apiKeyData } from "../../src/modules/db/api-key-data";

// Point TEST_DATABASE_URL at the API's isolated test database and trust the proxy's CA at startup.
const url = process.env.TEST_PQ_URL;
const pin = process.env.TEST_PQ_PUBLIC_KEY;
test.skipIf(!url || !pin || !process.env.TEST_DATABASE_URL)(
  "pinned HTTP write, read, history and WSS read through the strict TLS edge",
  async () => {
    const previousUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const db = new Database();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
    const credential = {
      ...apiKeyData("PQ transport integration", crypto.randomUUID()),
      requireHttps: true,
      canWrite: true,
      allowedMethods: '["GET","PUT"]',
    };
    const config = {
      serverUrl: url!,
      apiKey: credential.key,
      userId: credential.id,
      instanceId: "pq-client",
      mode: TransportMode.HTTP,
      postQuantumPublicKey: pin!,
      timeout: 10000,
    };
    const http = new HttpTransport(config);
    const socket = io(url! + "/sync", {
      transports: ["websocket"],
      auth: { apiKey: config.apiKey, userId: config.userId, instanceId: "pq-socket" },
      autoConnect: false,
      reconnection: false,
      timeout: 5000,
    });

    try {
      await db.onModuleInit();
      await db.orm.api_keys.create(credential);
      await http.connect();
      const requestId = crypto.randomUUID();
      const value = { message: "متن آزمایشی", sequence: 42 };
      const calls = async () =>
        (await db.orm.api_keys.where({ id: credential.id }).first())!.totalCalls;
      const before = await calls();
      const send = globalThis.fetch;
      // Return the duplicate's encrypted response to the SDK so it can authenticate and decode its status.
      const repeat = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const request = new Request(input, init);
        expect(request.url).toBe(url + "/api/v1/transport/exchange");
        const duplicate = request.clone();
        const first = await send(request);
        expect(first.status).toBe(200);
        await first.arrayBuffer();
        return send(duplicate);
      });
      try {
        const write = await http.setItem("example", value, {}, undefined, undefined, requestId);
        expect(write.success).toBe(false);
        expect(write.metadata?.status).toBe(409);
      } finally {
        repeat.mockRestore();
      }
      expect(await calls()).toBe(before + 1);
      // A fresh envelope with the same idempotency key can recover the original write result.
      const retried = await http.setItem("example", value, {}, undefined, undefined, requestId);
      expect(retried.success).toBe(true);
      const read = await http.getItem("example");
      expect(read.data?.value).toEqual(value);
      const history = await http.getHistory("example");
      expect(history.data?.map((revision) => revision.version)).toEqual([1]);

      await new Promise<void>((resolve, reject) => {
        socket.once("connect", resolve);
        socket.once("connect_error", reject);
        socket.connect();
      });
      const reply = await socket.timeout(5000).emitWithAck("sync:getAll", {});
      expect(reply.items).toContainEqual(expect.objectContaining({ key: "example", value }));
    } finally {
      socket.close();
      http.disconnect();
      await db.native.collection<{ _id: string }>("api_keys").deleteOne({ _id: credential.id });
      await db.onApplicationShutdown();
    }
  },
  30000,
);
