import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { createKV } from "../../../../packages/kv/src";
import { DurableObjects } from "../../../../packages/durable-objects/src";
import { apiKeyData } from "../../src/modules/db/api-key-data";
import { issueClientSession } from "../../src/domains/sync-storage/services/client-session";

const url = process.env.TEST_API_URL;
const databaseUrl = process.env.TEST_DATABASE_URL;
const dataScopes = ["kv:read", "kv:write", "durable-objects:read", "durable-objects:write"];

test.skipIf(!url || !databaseUrl)(
  "backend SDKs and dashboard enforce tenant, project and credential boundaries",
  async () => {
    const mongo = await new MongoClient(databaseUrl!).connect();
    const db = mongo.db();
    const tenant = crypto.randomUUID();
    const otherTenant = crypto.randomUUID();
    const project = crypto.randomUUID();
    const ns = "qa-" + crypto.randomUUID();
    const projectAccess = { projectId: project, readPrefixes: [], writePrefixes: [] };
    const makeKey = (tenantId: string, scopes: string[], access?: typeof projectAccess) => {
      const { id, ...fields } = apiKeyData("Backend security test", crypto.randomUUID());
      return {
        ...fields,
        _id: id,
        tenantId,
        scopes: JSON.stringify(scopes),
        metadata: JSON.stringify({ access }),
        canWrite: true,
        allowedMethods: '["GET","POST","PUT","PATCH","DELETE"]',
      };
    };
    const app = makeKey(tenant, dataScopes, projectAccess);
    const admin = makeKey(tenant, ["admin"]);
    const foreignAdmin = makeKey(otherTenant, ["admin"]);
    const reader = makeKey(tenant, ["kv:read"], projectAccess);
    const restricted = makeKey(tenant, dataScopes, { ...projectAccess, readPrefixes: ["some/"] });
    const allKeys = [
      app,
      admin,
      foreignAdmin,
      reader,
      restricted,
      makeKey(otherTenant, dataScopes),
      makeKey(tenant, dataScopes),
    ];
    const options = (apiKey: string) => ({
      serverUrl: url!,
      apiKey,
      namespace: ns,
      postQuantumPublicKey: process.env.TEST_BACKEND_PUBLIC_KEY,
    });
    const call = (path: string, key?: string, method = "GET", data?: unknown) =>
      fetch(url + "/api/v1/" + path, {
        method,
        headers: {
          ...(key ? { authorization: "Bearer " + key } : {}),
          "x-instance-id": "qa",
          "x-user-id": "qa",
          ...(data === undefined ? {} : { "content-type": "application/json" }),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
    const keys = db.collection<{ _id: string; key: string }>("api_keys");
    const tenants = db.collection<{ _id: string; isActive: boolean }>("tenants");
    const projects = db.collection<{
      _id: string;
      tenantId: string;
      name: string;
      createdAt: Date;
    }>("projects");
    try {
      await tenants.insertMany(
        [tenant, otherTenant].map((_id) => ({
          _id,
          isActive: true,
          name: "Backend test",
          createdAt: new Date(),
        })),
      );
      await projects.insertOne({
        _id: project,
        tenantId: tenant,
        name: "Backend test",
        createdAt: new Date(),
      });
      await keys.insertMany(allKeys);
      const kv = createKV(options(app.key));
      const objects = new DurableObjects(options(app.key)).namespace<number>(ns);
      const name = "گزارش/a?#";
      const path = "kv/" + ns + "/keys/" + encodeURIComponent(name);
      await kv.put(name, { value: "private" }, { ttlSeconds: 60 });
      expect((await kv.get(name))?.value).toEqual({ value: "private" });
      expect((await kv.list({ prefix: "گزارش/" })).keys.map((entry) => entry.key)).toEqual([name]);
      const batch = await kv.getMany([name, "absent", name]);
      expect(batch.map((entry) => entry?.value)).toEqual([
        { value: "private" },
        undefined,
        { value: "private" },
      ]);
      const operation = { idempotencyKey: "create-counter" };
      const first = await objects.put("counter", 1, 0, operation);
      expect(first.version).toBe(1);
      expect(
        (await objects.transaction("counter", (s) => ({ value: (s.value ?? 0) + 1 }))).version,
      ).toBe(2);
      expect(await objects.put("counter", 1, 0, operation)).toEqual(first);
      await expect(objects.put("counter", 100, 0, operation)).rejects.toMatchObject({
        status: 409,
      });
      await expect(objects.put("counter", 100, 1)).rejects.toMatchObject({ status: 409 });
      for (const key of allKeys.slice(-2)) {
        expect(await createKV(options(key.key)).get(name)).toBeNull();
        expect(
          (await new DurableObjects(options(key.key)).namespace(ns).get("counter")).exists,
        ).toBe(false);
      }
      const selected = "?projectId=" + project;
      const dashboard = await call("admin/" + path + selected, admin.key);
      expect(dashboard.status).toBe(200);
      expect(dashboard.headers.get("cache-control")).toContain("no-store");
      expect((await dashboard.json()).payload.value).toEqual({ value: "private" });
      expect(
        (await call("admin/" + path + selected, admin.key, "PUT", { value: "dashboard edit" }))
          .status,
      ).toBe(200);
      expect((await kv.get(name))?.value).toBe("dashboard edit");
      expect(
        (await call("admin/" + path + selected + "&tenantId=" + tenant, foreignAdmin.key)).status,
      ).toBe(403);
      expect((await call("admin/" + path + selected, foreignAdmin.key)).status).toBe(404);
      expect((await call("admin/" + path + selected, app.key)).status).toBe(403);
      expect((await call(path + "?api_key=" + app.key)).status).toBe(401);
      expect((await call(path, reader.key)).status).toBe(200);
      expect((await call(path, reader.key, "DELETE")).status).toBe(403);
      expect((await call("durable-objects/" + ns + "/objects/counter", reader.key)).status).toBe(
        403,
      );
      expect((await call(path, restricted.key)).status).toBe(403);
      expect(
        (await call(`admin/keys/${reader._id}`, admin.key, "PATCH", { canWrite: false })).status,
      ).toBe(200);
      const bulk = await call(`kv/${ns}/keys`, reader.key, "POST", {
        keys: [name, "missing", name],
      });
      expect(bulk.status).toBe(200);
      expect(bulk.headers.get("cache-control")).toContain("no-store");
      expect((await bulk.json()).payload.entries.map((entry: any) => entry?.value ?? null)).toEqual(
        ["dashboard edit", null, "dashboard edit"],
      );
      const backendNamespaces = {
        "kv:read": [ns],
        "kv:write": ["another"],
        "durable-objects:write": [ns],
        "durable-objects:read": ["another"],
      };
      expect(
        (
          await call("admin/keys/" + app._id, admin.key, "PATCH", {
            access: { ...projectAccess, backendNamespaces },
          })
        ).status,
      ).toBe(200);
      expect(
        (await call("admin/keys/" + app._id, admin.key, "PATCH", { access: projectAccess })).status,
      ).toBe(200);
      expect((await kv.get(name))?.value).toBe("dashboard edit");
      expect(
        (await call(`kv/${ns.toUpperCase()}/keys`, app.key, "POST", { keys: [name] })).status,
      ).toBe(403);
      await expect(kv.delete(name)).rejects.toMatchObject({ status: 403 });
      await expect(objects.list()).rejects.toMatchObject({ status: 403 });
      expect((await call(`kv/${ns.toUpperCase()}/keys`, app.key)).status).toBe(403);
      expect((await call(`durable-objects/${ns}/objects/counter`, app.key)).status).toBe(403);
      expect(
        (
          await call(`durable-objects/another/objects/missing`, app.key, "PUT", {
            expectedVersion: 0,
            value: true,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await call("admin/keys/" + app._id, admin.key, "PATCH", {
            access: { ...projectAccess, backendNamespaces: {} },
          })
        ).status,
      ).toBe(200);
      const session = issueClientSession({ id: app._id, key: app.key }, "qa", "main");
      expect((await call(path, session.token)).status).toBe(403);
      expect(
        (await call("admin/keys/" + reader._id, admin.key, "PATCH", { dataScopes: ["*"] })).status,
      ).toBe(400);
      const remove = { idempotencyKey: "delete-counter" };
      const deleted = await objects.delete("counter", 2, remove);
      expect(deleted.exists).toBe(false);
      expect(await objects.delete("counter", 2, remove)).toEqual(deleted);
      expect(await kv.delete(name)).toEqual({ deleted: true });
      await tenants.updateOne({ _id: tenant }, { $set: { isActive: false } });
      expect((await call(path, app.key)).status).toBe(403);
    } finally {
      try {
        await Promise.all([
          keys.deleteMany({ _id: { $in: allKeys.map((key) => key._id) } }),
          projects.deleteOne({ _id: project }),
          tenants.deleteMany({ _id: { $in: [tenant, otherTenant] } }),
          db.collection("kv_entries").deleteMany({ namespace: ns }),
          db.collection("durable_objects").deleteMany({ namespace: ns }),
          db
            .collection<{ _id: string }>("durable_object_receipts")
            .deleteMany({
              _id: {
                $in: ["create-counter", "delete-counter"].map((op) =>
                  JSON.stringify([
                    JSON.stringify([JSON.stringify([tenant, project]), ns, "counter"]),
                    op,
                  ]),
                ),
              },
            }),
          db
            .collection("sync_audits")
            .deleteMany({ userId: "tenant:" + tenant + ":admin:" + admin._id }),
        ]);
      } finally {
        await mongo.close();
      }
    }
  },
  30_000,
);
