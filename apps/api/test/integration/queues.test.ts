import "reflect-metadata";
import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { QueuesService } from "../../src/domains/queues/queues.service";
import type { Database } from "../../src/modules/db";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "atomic tenant-specific delivery, scheduling, retries and final lease expiry",
  async () => {
    const client = new MongoClient(process.env.TEST_DATABASE_URL!);
    const native = client.db("queue_test_" + crypto.randomUUID().replaceAll("-", ""));
    const jobs = native.collection<{ _id: string; availableAt: Date }>("queue_jobs");
    const api = new QueuesService({ native } as Database);
    try {
      await api.onModuleInit();
      const { id } = await api.send("owner", "reports", {
        value: { report: "weekly" },
        delaySeconds: 30,
        maxAttempts: 2,
      });
      expect(await api.claim("owner", "reports", {})).toBeNull();
      await jobs.updateOne({ _id: id }, { $set: { availableAt: new Date(0) } });
      expect(await api.claim("other", "reports", {})).toBeNull();
      const claims = await Promise.all(
        Array.from({ length: 8 }, () => api.claim("owner", "reports", {})),
      );
      expect(claims.filter(Boolean)).toHaveLength(1);
      const first = claims.find(Boolean)!;
      await api.settle("owner", "reports", id, { lease: first.lease, delaySeconds: 0 }, true);
      const last = await api.claim("owner", "reports", {});
      expect(last?.attempt).toBe(2);
      await expect(
        api.settle("owner", "reports", id, { lease: first.lease }, false),
      ).rejects.toThrow("Lease");
      expect(await api.failed("owner", "reports")).toEqual([]);
      await jobs.updateOne({ _id: id }, { $set: { availableAt: new Date(0) } });
      expect(await api.claim("owner", "reports", {})).toBeNull();
      expect((await api.failed("owner", "reports")).map((j) => j.id)).toEqual([id]);
      expect(await api.failed("other", "reports")).toEqual([]);
      await api.send("owner", "reports", { value: "ok", maxAttempts: 1 });
      const ok = await api.claim("owner", "reports", {});
      expect(await api.settle("owner", "reports", ok!.id, { lease: ok!.lease }, false)).toEqual({
        acknowledged: true,
      });
      await expect(
        api.send("owner", "reports", { value: null, delaySeconds: -1 }),
      ).rejects.toThrow();
    } finally {
      await native.dropDatabase();
      await client.close();
    }
  },
);
