import { test, expect } from "bun:test";
import { BSON, Long, MongoClient } from "mongodb";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openValue, installValueKeys } from "../../src/modules/db/value-cipher";
import { encryptExisting } from "../../prisma/encrypt-values";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "tenant backfill is resumable and reads KMS-wrapped configuration through the CLI",
  async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.pathname = "/cipher_legacy_" + crypto.randomUUID().replaceAll("-", "");
    const db = new MongoClient(url.href);
    const dir = await mkdtemp(join(tmpdir(), "sync-kms-"));
    const file = join(dir, "keys.json");
    const key = randomBytes(32);
    let returnedKey = key;
    const arn = "arn:aws:kms:us-east-1:123456789012:key/00000000-0000-0000-0000-000000000001";
    const config = {
      private: { active: "one", keys: { one: { keyArn: arn, wrapped: "dGVzdA==" } } },
    };
    const contexts: unknown[] = [];
    const kms = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const body = await req.json();
        contexts.push(body.EncryptionContext);
        if (body.KeyId !== arn || req.headers.get("x-amz-target") !== "TrentService.Decrypt")
          return new Response(null, { status: 400 });
        return Response.json({ Plaintext: returnedKey.toString("base64"), KeyId: arn });
      },
    });
    try {
      await writeFile(file, JSON.stringify(config));
      const kv = db.db().collection<{ _id: string; owner: string; json: string }>("kv_entries");
      await kv.insertMany([
        { _id: "a", owner: '["private","p"]', json: '"secret"' },
        { _id: "b", owner: '[null,"p"]', json: '"public"' },
      ]);
      const objectOwner = JSON.stringify([JSON.stringify(["private", "p"]), "jobs", "one"]);
      const receiptId = JSON.stringify([objectOwner, "op"]);
      const receipts = db
        .db()
        .collection<{ _id: string; result: unknown; sealedResult?: string }>(
          "durable_object_receipts",
        );
      await receipts.insertOne({ _id: receiptId, result: { count: Long.fromNumber(7) } });
      const env = {
        ...process.env,
        DATABASE_URL: url.href,
        SYNC_VALUE_KEYS_FILE: file,
        AWS_REGION: "us-east-1",
        AWS_EC2_METADATA_DISABLED: "true",
        AWS_ACCESS_KEY_ID: "test",
        AWS_SECRET_ACCESS_KEY: "test",
        AWS_ENDPOINT_URL_KMS: kms.url.origin,
      };
      const run = async (apply: boolean) => {
        const child = Bun.spawn(
          [
            process.execPath,
            "prisma/encrypt-values.ts",
            "--tenant",
            "private",
            ...(apply ? ["--apply"] : []),
          ],
          { cwd: join(import.meta.dir, "../.."), env, stdout: "pipe", stderr: "pipe" },
        );
        const out = await new Response(child.stdout).text();
        const err = await new Response(child.stderr).text();
        if ((await child.exited) !== 0) throw new Error(err);
        return JSON.parse(out);
      };
      expect((await run(false)).rows.kv_entries).toBe(1);
      expect((await kv.findOne({ _id: "a" }))?.json).toBe('"secret"');
      expect(await db.db().collection("tenant_value_key_versions").countDocuments()).toBe(0);
      expect((await run(true)).rows).toMatchObject({ kv_entries: 1, durable_object_receipts: 1 });
      expect(contexts).toEqual([
        { service: "sync-store", tenant: "private" },
        { service: "sync-store", tenant: "private" },
      ]);
      returnedKey = randomBytes(32);
      await expect(run(true)).rejects.toThrow("different material");
      await installValueKeys(config, async () => Buffer.from(key));
      expect(await encryptExisting(db, "private", true)).toMatchObject({
        kv_entries: 0,
        durable_object_receipts: 0,
      });
      const receipt = await receipts.findOne({ _id: receiptId });
      expect(receipt?.result).toBeNull();
      const saved = BSON.deserialize(
        Buffer.from(openValue("private", receipt!.sealedResult!), "base64"),
        { promoteValues: false },
      );
      expect(Long.isLong(saved.result.count)).toBe(true);
      expect(saved.result.count.toNumber()).toBe(7);
      expect(openValue("private", (await kv.findOne({ _id: "a" }))!.json)).toBe('"secret"');
      expect((await kv.findOne({ _id: "b" }))?.json).toBe('"public"');
      await kv.updateOne({ _id: "a" }, { $set: { json: "ssenc1.one.broken" } });
      await expect(encryptExisting(db, "private", false)).rejects.toThrow();
    } finally {
      await installValueKeys({}, async () => key);
      kms.stop(true);
      await db.db().dropDatabase();
      await db.close();
      await rm(dir, { recursive: true });
    }
  },
);
