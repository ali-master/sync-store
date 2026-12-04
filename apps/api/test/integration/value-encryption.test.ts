import "reflect-metadata";
import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { randomBytes } from "node:crypto";
import {
  openValue,
  sealValue,
  installValueKeys,
  configureValueEncryption,
} from "../../src/modules/db/value-cipher";
import { SyncStorageRepository } from "../../src/domains/sync-storage/repositories/sync-storage.repository";
import { clusterParser, clusterPacket } from "../../src/transport/cluster-packet";
import { Encoder, PacketType } from "socket.io-parser";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "tenant encryption keeps values out of sync/history/commits/outbox and supports rotation",
  async () => {
    const client = new MongoClient(process.env.TEST_DATABASE_URL!);
    const native = client.db("cipher_test_" + crypto.randomUUID().replaceAll("-", ""));
    const v1 = randomBytes(32),
      v2 = randomBytes(32);
    const unwrap = async (_tenant: string, key: { wrapped: string }) =>
      Buffer.from(key.wrapped === "1" ? v1 : v2);
    const versions = {
      first: { keyArn: "kms-test", wrapped: "1" },
      second: { keyArn: "kms-test", wrapped: "2" },
    };
    const tenant = "private",
      userId = "tenant:private:alice",
      secret = "cobalt-test-" + crypto.randomUUID();
    const repo = new SyncStorageRepository({ client, native } as any);
    try {
      await installValueKeys({ private: { active: "first", keys: versions } }, unwrap);
      const one = sealValue(tenant, secret);
      expect(sealValue(tenant, secret)).not.toBe(one);
      expect(() => openValue("other", one)).toThrow();
      const [prefix, ver, encoded] = one.split(".");
      const bits = Buffer.from(encoded, "base64url");
      bits[bits.length - 1] ^= 1;
      expect(() =>
        openValue(tenant, [prefix, ver, bits.toString("base64url")].join(".")),
      ).toThrow();
      await installValueKeys({ private: { active: "second", keys: versions } }, unwrap);
      expect(openValue(tenant, one)).toBe(secret);
      expect(sealValue(tenant, secret)).toStartWith("ssenc1.second.");
      const item = await repo.upsert({
        userId,
        key: "k",
        instanceId: "test",
        value: { secret },
        metadata: { hint: secret },
        version: 1,
        timestamp: Date.now(),
        lastModified: new Date(),
      });
      expect(item.value).toEqual({ secret });
      const history = await repo.history(userId, "k");
      expect(JSON.parse(history[0].value)).toEqual({ secret });
      for (const collection of ["sync_storage_items", "storage_history", "version_blobs"]) {
        const row = await native.collection(collection).findOne({});
        expect(row).toBeTruthy();
        expect(JSON.stringify(row)).not.toContain(secret);
      }
      await repo.upsert({ ...item, timestamp: Date.now(), lastModified: new Date() });
      expect(await native.collection("version_blobs").countDocuments()).toBe(1);
      const items = native.collection("sync_storage_items");
      const legacy = '"legacy-private-record"';
      await items.updateOne(
        { userId, key: "k" },
        { $set: { value: legacy, metadata: null, outbox: [] } },
      );
      await native.collection("storage_history").deleteMany({});
      await repo.delete(userId, "k");
      const deleted = await items.findOne({ userId, key: "k" });
      expect(deleted?.isDeleted).toBe(true);
      expect(JSON.stringify(deleted)).not.toContain("legacy-private-record");
      expect(
        (await native.collection("storage_history").find({}).toArray()).every((row) =>
          row.value.startsWith("ssenc1."),
        ),
      ).toBe(true);
      const data = { value: secret };
      const packet = clusterPacket(tenant, "sync:update", data);
      expect(JSON.stringify(packet)).not.toContain(secret);
      expect(
        new clusterParser.Encoder().encode({ type: PacketType.EVENT, nsp: "/sync", data: packet }),
      ).toEqual(
        new Encoder().encode({ type: PacketType.EVENT, nsp: "/sync", data: ["sync:update", data] }),
      );
      await native
        .collection<{ _id: string; versions: string[] }>("tenant_value_key_versions")
        .insertOne({ _id: tenant, versions: ["second"] });
      await expect(configureValueEncryption(native, "")).rejects.toThrow("missing");
    } finally {
      await installValueKeys({}, unwrap);
      await native.dropDatabase();
      await client.close();
    }
  },
);
