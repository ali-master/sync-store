import "reflect-metadata";
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";
import type { Database } from "../../src/modules/db";
import { installValueKeys } from "../../src/modules/db/value-cipher";
import { KvService } from "../../src/domains/kv/kv.service";
import { DurableObjectsService } from "../../src/domains/durable-objects/durable-objects.service";
import { runMutation } from "../../src/domains/sync-storage/repositories/mutation-context";
import { receiptTenant } from "../../src/domains/sync-storage/repositories/receipt-cipher";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "protected tenant KV, object values and both kinds of receipts keep replay and BSON types",
  async () => {
    const client = await new MongoClient(process.env.TEST_DATABASE_URL!).connect();
    const native = client.db("encrypted_" + crypto.randomUUID().replaceAll("-", ""));
    const db = { native, client } as Database;
    const tenant = "tenant-a";
    const owner = JSON.stringify([tenant, "project"]);
    const kv = new KvService(db);
    const objects = new DurableObjectsService(db);
    const value = { description: "unique-sensitive-marker", quoted: { $set: true } };
    const put = (id: string, requestId: string, version = 0) =>
      objects.put(owner, "work", id, { expectedVersion: version, value }, requestId);
    const user = "tenant:tenant-a:alice";
    const date = new Date("2026-01-02T03:04:05.123Z");
    const result = { createdAt: date, contents: value };
    try {
      await kv.put(owner, "work", "legacy", { value });
      const historic = await put("legacy", "old");
      await runMutation(
        db,
        user,
        "old",
        { key: "legacy" },
        async () => "ssenc1.user-provided-text",
      );
      await installValueKeys(
        { [tenant]: { active: "v1", keys: { v1: { keyArn: "local-test", wrapped: "test" } } } },
        async () => randomBytes(32),
      );
      await kv.put(owner, "work", "new", { value });
      const kvRecords = await native.collection("kv_entries").find({ owner }).toArray();
      expect(kvRecords.find((r) => r.key === "new")?.json).toStartWith("ssenc1.v1.");
      expect(JSON.stringify(kvRecords.find((r) => r.key === "new"))).not.toContain(
        value.description,
      );
      expect((await kv.get(owner, "work", "new")).value).toEqual(value);
      expect(
        (await kv.getMany(owner, "work", { keys: ["legacy", "new", "missing"] })).entries.map(
          (r) => r?.value,
        ),
      ).toEqual([value, value, undefined]);
      const fresh = await put("new", "same");
      await put("new", "later", 1);
      expect(await put("new", "same")).toEqual(fresh);
      expect(await put("legacy", "old")).toEqual(historic);
      const stored = await native.collection("durable_objects").findOne({ owner, id: "new" });
      expect(stored?.value).toStartWith("ssenc1.v1.");
      expect((await objects.get(owner, "work", "new")).value).toEqual(value);
      const foreign = JSON.stringify(["tenant-b", "project"]);
      await native
        .collection("durable_objects")
        .insertOne({
          ...stored!,
          _id: JSON.stringify([foreign, "work", "copy"]) as any,
          owner: foreign,
          id: "copy",
        });
      await expect(objects.get(foreign, "work", "copy")).rejects.toThrow("encryption key");
      const receiptResult = await runMutation(db, user, "new", { key: "r" }, async () => result);
      expect(
        await runMutation(db, user, "new", { key: "r" }, async () => {
          throw new Error("must not execute");
        }),
      ).toEqual(receiptResult);
      expect(await runMutation(db, user, "old", { key: "legacy" }, async () => null)).toBe(
        "ssenc1.user-provided-text",
      );
      for (const name of ["durable_object_receipts", "mutation_receipts"] as const) {
        const records = await native
          .collection(name)
          .find({ sealedResult: { $exists: true } })
          .toArray();
        expect(records.length).toBeGreaterThan(0);
        for (const record of records) {
          expect(record.result).toBeNull();
          expect(record.sealedResult).toStartWith("ssenc1.v1.");
          expect(receiptTenant(name, String(record._id))).toBe(tenant);
          expect(JSON.stringify(record)).not.toContain(value.description);
        }
      }
    } finally {
      await installValueKeys({}, async () => randomBytes(32));
      await native.dropDatabase();
      await client.close();
    }
  },
);
