import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { Queue } from "../../../../packages/queues/src";
import { apiKeyData } from "../../src/modules/db/api-key-data";

const url = process.env.TEST_API_URL;
const dbUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!url || !dbUrl)(
  "queue SDK schedules, reclaims and acknowledges jobs inside its authorized namespace",
  async () => {
    const client = await new MongoClient(dbUrl!).connect();
    const db = client.db();
    const tenant = crypto.randomUUID();
    const namespace = "jobs-" + crypto.randomUUID();
    const tenantRows = db.collection<{ _id: string; isActive: boolean }>("tenants");
    const keys = db.collection<{ _id: string; key: string }>("api_keys");
    const mkKey = (scopes: string[], local: string | null, limited: boolean) => {
      const { id, ...rest } = apiKeyData("Queue HTTP integration", crypto.randomUUID());
      const backendNamespaces = Object.fromEntries(scopes.map((scope) => [scope, [namespace]]));
      return {
        ...rest,
        _id: id,
        tenantId: local,
        scopes: JSON.stringify(scopes),
        canWrite: true,
        metadata: limited
          ? JSON.stringify({
              access: {
                projectId: "default",
                readPrefixes: [],
                writePrefixes: [],
                backendNamespaces,
              },
            })
          : null,
      };
    };
    const producer = mkKey(["queue:send"], tenant, true);
    const consumer = mkKey(["queue:consume"], tenant, true);
    const other = mkKey(["queue:consume"], null, false);
    const admin = mkKey(["admin"], tenant, false);
    const makeQueue = (key: string, name = namespace) =>
      new Queue<{ payload: string }>({
        serverUrl: url!,
        name,
        apiKey: key,
        postQuantumPublicKey: process.env.TEST_BACKEND_PUBLIC_KEY,
      });
    const failed = async (key: string, query = "") =>
      fetch(`${url}/api/v1/admin/queues/${namespace}/failed${query}`, {
        headers: {
          authorization: "Bearer " + key,
          "x-user-id": "queue-qa",
          "x-instance-id": "queue-tests",
        },
      });
    try {
      await tenantRows.insertOne({
        _id: tenant,
        isActive: true,
        name: "Queue tests",
        createdAt: new Date(),
      } as any);
      await keys.insertMany([producer, consumer, other, admin]);
      const sender = makeQueue(producer.key);
      const worker = makeQueue(consumer.key);
      const value = { payload: "scheduled job" };
      const scheduled = await sender.send(value, { delaySeconds: 2, maxAttempts: 3 });
      expect(await worker.claim()).toBeNull();
      await expect(sender.claim()).rejects.toMatchObject({ status: 403 });
      await expect(worker.send(value)).rejects.toMatchObject({ status: 403 });
      await expect(
        makeQueue(producer.key, namespace.toUpperCase()).send(value),
      ).rejects.toMatchObject({ status: 403 });
      await expect(makeQueue(consumer.key, "other").claim()).rejects.toMatchObject({ status: 403 });
      await Bun.sleep(Math.max(0, Date.parse(scheduled.availableAt) - Date.now() + 25));
      expect(await makeQueue(other.key).claim()).toBeNull();
      const first = await worker.claim();
      expect(first).toMatchObject({ id: scheduled.id, value, attempt: 1 });
      expect(await worker.retry(first!, 0)).toEqual({ released: true });
      const second = await worker.claim();
      expect(second).toMatchObject({ id: scheduled.id, value, attempt: 2 });
      expect(second!.lease).not.toBe(first!.lease);
      await expect(worker.ack(first!)).rejects.toMatchObject({ status: 409 });
      expect(await worker.ack(second!)).toEqual({ acknowledged: true });
      expect(await worker.claim()).toBeNull();
      const terminal = await sender.send(value, { maxAttempts: 1 });
      await worker.retry((await worker.claim())!, 0);
      expect(await worker.claim()).toBeNull();
      expect((await failed(producer.key)).status).toBe(403);
      expect((await failed(admin.key, "?tenantId=default")).status).toBe(403);
      const result = await failed(admin.key);
      expect(result.status).toBe(200);
      const { payload } = await result.json();
      expect(payload).toHaveLength(1);
      expect(payload[0]).toMatchObject({ id: terminal.id, attempt: 1 });
      expect(payload[0]).not.toHaveProperty("lease");
      expect(payload[0]).not.toHaveProperty("value");
    } finally {
      try {
        await keys.deleteMany({ _id: { $in: [producer._id, consumer._id, other._id, admin._id] } });
        await tenantRows.deleteOne({ _id: tenant });
        await db.collection("queue_jobs").deleteMany({ queue: namespace });
      } finally {
        await client.close();
      }
    }
  },
  30_000,
);
