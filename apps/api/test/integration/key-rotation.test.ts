import "reflect-metadata";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { Database } from "../../src/modules/db/db.client";
import { apiKeyData } from "../../src/modules/db/api-key-data";
import { ApiKeyGuard } from "../../src/domains/sync-storage/guards/api-key.guard";
import { issueClientSession } from "../../src/domains/sync-storage/services/client-session";
import {
  credentialHash,
  rotateCredential,
  revokePreviousCredential,
  rotationStatus,
} from "../../src/domains/sync-storage/services/key-rotation";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "overlap admits both versions under one policy and quota, then revokes direct, delegated and socket delivery",
  (done) => {
    exercise().then(() => done(), done);
  },
  30000,
);
async function exercise() {
  const prior = process.env.DATABASE_URL;
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const database = new Database();
  if (prior === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prior;
  await database.onModuleInit();
  const raw = "ss_" + randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  const app = apiKeyData("rotation", raw);
  const admin = { ...apiKeyData("administrator", randomUUID()), scopes: '["admin"]' };
  const tenantId = randomUUID();
  const guard = new ApiKeyGuard(database);
  const req = (key: string) =>
    ({
      method: "GET",
      headers: { "x-api-key": key, "x-user-id": "user", "x-instance-id": "qa" },
      params: {},
      url: "/api/v1/keys",
      query: {},
      socket: {},
    }) as any;
  try {
    await database.orm.tenants.create({
      id: tenantId,
      name: "rotation",
      isActive: true,
      createdAt: new Date(),
    });
    await database.orm.api_keys.create({ ...app, tenantId });
    await database.orm.api_keys.create(admin);
    const original = req(raw);
    expect(await guard.authorize(original)).toBe(true);
    const delegated = issueClientSession(original.apiKey, "user", "main");
    const replacement = await rotateCredential(database.native, app.id, tenantId, 120);
    expect(replacement.key).not.toBe(raw);
    await expect(rotateCredential(database.native, app.id, tenantId, 60)).rejects.toThrow(
      "overlap",
    );
    await expect(rotateCredential(database.native, admin.id, null, 60)).rejects.toThrow(
      "Administrator",
    );
    await expect(revokePreviousCredential(database.native, app.id, "foreign")).rejects.toThrow(
      "not found",
    );
    for (const key of [raw, replacement.key, delegated.token])
      expect(await guard.authorize(req(key))).toBe(true);
    const oldRequest = req(raw);
    await guard.authorize(oldRequest);
    const child = issueClientSession(oldRequest.apiKey, "user", "main");
    expect(child.expiresAt).toBeLessThanOrEqual(replacement.previousExpiresAt!.getTime());
    const subscriber = { apiKeyId: app.id, credentialHash: credentialHash(raw) };
    expect(await guard.canReceive(subscriber, "key")).toBe(true);
    const status = await rotationStatus(database.native, app.id, tenantId);
    expect(status.previous?.lastUsedAt).toBeInstanceOf(Date);
    expect(status.currentLastUsedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(status)).not.toContain(raw);
    expect((await database.orm.api_keys.where({ id: app.id }).first())?.totalCalls).toBe(5);
    expect((await revokePreviousCredential(database.native, app.id, tenantId)).revoked).toBe(true);
    for (const key of [raw, delegated.token, child.token])
      await expect(guard.authorize(req(key))).rejects.toThrow();
    expect(await guard.canReceive(subscriber, "key")).toBe(false);
    expect(await guard.authorize(req(replacement.key))).toBe(true);
    const next = await rotateCredential(database.native, app.id, tenantId, 1);
    await database.native
      .collection<any>("api_keys")
      .updateOne({ _id: app.id }, { $set: { "keyRotation.previous.expiresAt": new Date(0) } });
    await expect(guard.authorize(req(replacement.key))).rejects.toThrow();
    expect(await guard.authorize(req(next.key))).toBe(true);
  } finally {
    await database.native
      .collection<any>("api_keys")
      .deleteMany({ _id: { $in: [app.id, admin.id] } });
    await database.native.collection<any>("tenants").deleteOne({ _id: tenantId });
    await database.onApplicationShutdown();
  }
}
