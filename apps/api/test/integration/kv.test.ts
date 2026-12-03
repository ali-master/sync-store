import "reflect-metadata";
import { describe, expect, test } from "bun:test";
import { MongoClient, type Document } from "mongodb";
import { ensureKvIndexes, KV_COLLECTION } from "../../src/domains/kv/kv.indexes";
import { KvService } from "../../src/domains/kv/kv.service";
import type { Database } from "../../src/modules/db";

describe.skipIf(!process.env.TEST_DATABASE_URL)("Mongo-backed KV", () => {
  test("atomic overwrites, exact expiry and cursor pages stay inside tenant, project and namespace", async () => {
    const client = new MongoClient(process.env.TEST_DATABASE_URL!, { monitorCommands: true });
    const listCommands: Document[] = [];
    const bulkCommands: Document[] = [];
    client.on("commandStarted", ({ command }) => {
      if (command.find === KV_COLLECTION && command.filter?._id?.$in) bulkCommands.push(command);
      if (command.find === KV_COLLECTION && command.sort) listCommands.push(command);
    });
    const native = client.db(`kv_test_${crypto.randomUUID().replaceAll("-", "")}`);
    const kv = new KvService({ native } as Database);
    const first = JSON.stringify(["tenant-a", "one"]);
    const second = JSON.stringify(["tenant-a", "two"]);
    const third = JSON.stringify(["tenant-b", "one"]);
    try {
      await ensureKvIndexes(native);
      const entries = native.collection(KV_COLLECTION);
      const indexes = await entries.listIndexes().toArray();
      expect(indexes.some((idx) => idx.expireAfterSeconds === 0 && idx.key.expiresAt === 1)).toBe(
        true,
      );
      for (const [owner, namespace, value] of [
        [first, "n", "ours"],
        [second, "n", "project"],
        [third, "n", "tenant"],
        [first, "m", "namespace"],
      ])
        await kv.put(owner, namespace, "a/b", { value });
      await Promise.all(
        Array.from({ length: 30 }, (_, value) => kv.put(first, "n", "shared", { value })),
      );
      expect(await entries.countDocuments({ owner: first, namespace: "n", key: "shared" })).toBe(1);
      expect(typeof (await kv.get(first, "n", "shared")).value).toBe("number");
      await kv.put(first, "n", "a/😀", { value: null, ttlSeconds: 15 });
      expect((await kv.get(first, "n", "a/😀")).expiresAt).toBeString();
      expect(await kv.put(first, "n", "a/😀", { value: null })).toEqual({
        key: "a/😀",
        expiresAt: null,
      });
      expect((await kv.get(first, "n", "a/😀")).value).toBeNull();
      await kv.put(first, "n", "a/expired", { value: 42 });
      await entries.updateOne(
        { owner: first, key: "a/expired" },
        { $set: { expiresAt: new Date(0) } },
      );
      await expect(kv.get(first, "n", "a/expired")).rejects.toThrow("not found");
      expect(await kv.remove(first, "n", "a/expired")).toEqual({ deleted: false });
      const expiring = await kv.put(first, "n", "a/b", { value: "ours", ttlSeconds: 30 });
      expect(expiring.expiresAt).toBeString();
      const requested = ["a/b", "a/expired", "a/😀", "missing", "a/b"];
      expect((await kv.getMany(first, "n", { keys: requested })).entries).toEqual([
        { ...expiring, value: "ours" },
        null,
        { key: "a/😀", value: null, expiresAt: null },
        null,
        { ...expiring, value: "ours" },
      ]);
      expect(bulkCommands).toHaveLength(1);
      const filter = bulkCommands[0].filter;
      expect(filter._id.$in).toHaveLength(4);
      const bulkPlan = (await entries.find(filter).explain("executionStats")).executionStats;
      expect(bulkPlan.totalDocsExamined).toBeLessThanOrEqual(4);
      await kv.put(first, "limits", "big", { value: "x".repeat(200_000) });
      await expect(kv.getMany(first, "limits", { keys: ["big", "big", "big"] })).rejects.toThrow(
        "512 KiB",
      );
      await expect(kv.getMany(first, "n", { keys: ["bad\u0000"] })).rejects.toThrow(
        "Invalid KV key",
      );
      await expect(kv.getMany(first, "n", { keys: [] })).rejects.toThrow("1 to 32");
      const page = await kv.list(first, "n", { prefix: "a/", limit: 1 });
      expect(page).toEqual({ keys: [expiring], nextCursor: "a/b" });
      expect(
        await kv.list(first, "n", { prefix: "a/", cursor: page.nextCursor!, limit: 1 }),
      ).toEqual({
        keys: [{ key: "a/😀", expiresAt: null }],
        nextCursor: null,
      });
      expect(listCommands).toHaveLength(2);
      for (const { filter, projection, sort, limit } of listCommands) {
        expect(projection).toEqual({ _id: 0, key: 1, expiresAt: 1 });
        expect(limit).toBe(2);
        const plan = await entries
          .find(filter, { projection })
          .sort(sort)
          .limit(limit)
          .explain("executionStats");
        expect(plan.executionStats.nReturned).toBeGreaterThan(0);
        expect(plan.executionStats.totalKeysExamined).toBeGreaterThan(0);
        expect(plan.executionStats.totalDocsExamined).toBe(0);
      }
      expect(await kv.remove(first, "n", "a/b")).toEqual({ deleted: true });
      expect(await kv.remove(first, "n", "a/b")).toEqual({ deleted: false });
      expect((await kv.get(second, "n", "a/b")).value).toBe("project");
      expect((await kv.get(third, "n", "a/b")).value).toBe("tenant");
      expect((await kv.get(first, "m", "a/b")).value).toBe("namespace");
      const irregular = JSON.parse('{"a.b":false,"$eq":2,"__proto__":null}');
      await kv.put(first, "n", "a/expired", { value: irregular });
      expect((await kv.get(first, "n", "a/expired")).value).toEqual(irregular);
    } finally {
      await native.dropDatabase();
      await client.close();
    }
  });
});
