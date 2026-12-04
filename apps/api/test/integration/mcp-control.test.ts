import { test, expect } from "bun:test";
import { MongoClient } from "mongodb";
import { apiKeyData } from "../../src/modules/db/api-key-data";

const base = process.env.TEST_API_URL,
  database = process.env.TEST_DATABASE_URL;
test.skipIf(!base || !database)(
  "HTTP MCP policy, time-series history and tenant isolation",
  async () => {
    const mongo = await new MongoClient(database!).connect(),
      db = mongo.db();
    const tenant = crypto.randomUUID(),
      other = crypto.randomUUID();
    const make = (tenantId: string) => {
      const { id, ...fields } = apiKeyData("MCP integration", crypto.randomUUID());
      return {
        ...fields,
        _id: id,
        tenantId,
        canWrite: true,
        scopes: '["admin","kv:read","kv:write"]',
        allowedMethods: '["GET","POST","PUT","DELETE"]',
      };
    };
    const key = make(tenant),
      foreign = make(other);
    const keys = db.collection<{ _id: string }>("api_keys"),
      tenants = db.collection<{ _id: string }>("tenants");
    const request = (path: string, method: string, secret: string, body?: unknown) =>
      fetch(base + path, {
        method,
        headers: {
          authorization: "Bearer " + secret,
          "x-user-id": "qa",
          "x-instance-id": "qa",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const call = async () =>
      (
        await request("/mcp", "POST", key.key, {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "kv-put",
            arguments: { namespace: "qa", key: "example", value: "private-value" },
          },
        })
      ).text();
    const report = async (secret: string) =>
      (await (await request("/api/v1/admin/mcp-control", "GET", secret)).json()).payload;
    try {
      await tenants.insertMany(
        [tenant, other].map((_id) => ({
          _id,
          isActive: true,
          name: "MCP QA",
          createdAt: new Date(),
        })),
      );
      await keys.insertMany([key, foreign]);
      const success = await call();
      expect(success).not.toContain('"isError":true');
      const path = "/api/v1/admin/mcp-control/kv-put";
      expect(
        (await request(path, "PUT", key.key, { enabled: true, keys: ["different-key-id"] })).status,
      ).toBe(200);
      expect(await call()).toContain("MCP access denied");
      const data = await report(key.key);
      expect(data.tools.find((t: any) => t.name === "kv-put").keys).toEqual(["different-key-id"]);
      expect(data.events.map((e: any) => e.status)).toEqual(
        expect.arrayContaining(["started", "success", "denied", "received"]),
      );
      expect(JSON.stringify(data.events)).not.toContain("private-value");
      expect((await report(foreign.key)).events).toEqual([]);
      const info = await db.listCollections({ name: "mcp_events" }).next();
      expect(info?.type).toBe("timeseries");
    } finally {
      await keys.deleteMany({ _id: { $in: [key._id, foreign._id] } });
      await tenants.deleteMany({ _id: { $in: [tenant, other] } });
      await mongo.close();
    }
  },
);
