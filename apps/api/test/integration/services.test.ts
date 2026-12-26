import { pages } from "../../../docs/content/docs/meta.json";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { openValue } from "../../src/modules/db/value-cipher";
import { apiKeyData } from "../../src/modules/db/api-key-data";
import { dataScopes } from "../../src/domains/server-storage/namespace-grants";

const base = process.env.TEST_API_URL,
  database = process.env.TEST_DATABASE_URL;
describe.skipIf(!base || !database)("Project services over HTTP", () => {
  const tenant = crypto.randomUUID(),
    other = crypto.randomUUID();
  const owner = JSON.stringify([tenant, "default"]);
  const ns = crypto.randomUUID();
  const make = (tenantId: string, admin = false) => {
    const { id, ...fields } = apiKeyData("Services QA", crypto.randomUUID());
    return {
      ...fields,
      _id: id,
      tenantId,
      canWrite: true,
      rateLimitPerSecond: 500,
      scopes: JSON.stringify(admin ? ["admin", ...dataScopes] : dataScopes),
      allowedMethods: '["GET","POST","PUT","DELETE","PATCH"]',
    };
  };
  const admin = make(tenant, true),
    client = make(tenant),
    foreign = make(other);
  let mongo: MongoClient;
  beforeAll(async () => {
    mongo = await new MongoClient(database!).connect();
    await mongo
      .db()
      .collection<{ _id: string }>("tenants")
      .insertMany(
        [tenant, other].map((_id) => ({
          _id,
          isActive: true,
          name: "Services QA",
          createdAt: new Date(),
        })),
      );
    await mongo.db().collection<{ _id: string }>("api_keys").insertMany([admin, client, foreign]);
  });
  afterAll(async () => {
    if (!mongo) return;
    const db = mongo.db();
    await db
      .collection<{ _id: string }>("api_keys")
      .deleteMany({ _id: { $in: [admin._id, client._id, foreign._id] } });
    await db.collection<{ _id: string }>("tenants").deleteMany({ _id: { $in: [tenant, other] } });
    for (const name of [
      "service_cache",
      "service_presence",
      "service_flags",
      "flag_repositories",
      "flag_versions",
      "flag_values",
      "channel_events",
      "service_schedules",
      "schedule_runs",
      "queue_jobs",
      "agent_approvals",
      "service_agents",
      "service_limits",
      "service_alerts",
      "kv_entries",
    ])
      await db
        .collection(name)
        .deleteMany({ owner: { $in: [owner, JSON.stringify([other, "default"])] } });
    for (const name of [
      "service_permissions",
      "service_locks",
      "channel_sequences",
      "service_schemas",
      "tab_policies",
      "alert_rules",
    ])
      await db.collection<{ _id: string }>(name).deleteMany({
        _id: { $in: [owner, JSON.stringify([owner, ns]), JSON.stringify([owner, ns, "item"])] },
      });
    await mongo.close();
  });
  const request = (
    path: string,
    body: unknown,
    secret = client.key,
    method = "POST",
    branch = "main",
  ) =>
    fetch(base + path, {
      method,
      headers: {
        authorization: "Bearer " + secret,
        "x-user-id": "qa",
        "x-instance-id": "qa",
        "x-branch": branch,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function send(path: string, body: unknown, secret = client.key, method = "POST") {
    const response = await request("/api/v1/" + path, body, secret, method);
    if (!response.ok)
      throw new Error(path + " " + response.status + " " + (await response.text()).slice(0, 320));
    return (await response.json()).payload;
  }
  const run = (path: string, body: unknown = {}, secret = client.key) =>
    send("services/" + ns + "/" + path, body, secret);
  const control = (path: string, body: unknown = {}, namespace = ns as string) =>
    send("admin/services/" + namespace + "/" + path, body, admin.key);
  const item = { key: "item" };
  test("a policy change revokes and restores an active key without affecting another tenant", async () => {
    const list = (secret = client.key) =>
      request("/api/v1/services/" + ns + "/database/list", { after: 0 }, secret);
    expect((await list()).ok).toBe(true);
    const { version } = await control(
      "permissions/save",
      {
        version: 0,
        policy: { roles: [], bindings: [{ principal: client._id, roles: [] }] },
      },
      "default",
    );
    try {
      expect((await list()).status).toBe(403);
      expect((await list(foreign.key)).ok).toBe(true);
    } finally {
      await control(
        "permissions/save",
        { version, policy: { roles: [], bindings: [] } },
        "default",
      );
    }
    expect((await list()).ok).toBe(true);
  });
  test("catalog exposes only validated operations and protects administrative actions", async () => {
    const groups = await send("admin/services", undefined, admin.key, "GET");
    const enterprise = pages
      .slice(pages.indexOf("---Enterprise---") + 1, pages.indexOf("---Guides---"))
      .map((p) => p.slice("guides/".length));
    const commands = await control("cli/commands");
    expect(groups.map((group: { name: string }) => group.name).sort()).toEqual(
      [
        "cache",
        "locks",
        "tabs",
        "pubsub",
        "presence",
        "webhooks",
        "scheduler",
        "flags",
        "dead-letters",
        "rate-limiter",
        "schema",
        "agents",
        "storage",
        "recovery",
        "alerts",
        ...enterprise,
      ].sort(),
    );
    const list = await request(
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      admin.key,
    );
    const message = (await list.text()).split("\n").find((line) => line.startsWith("data: "));
    const tools = JSON.parse(message!.slice(6)).result.tools.map(
      (tool: { name: string }) => tool.name,
    );
    for (const group of groups) {
      expect(group.actions.map((v: { action: string }) => v.action).sort()).toEqual(
        commands
          .filter((c: { service: string }) => c.service === group.name)
          .map((c: { action: string }) => c.action)
          .sort(),
      );
      for (const { action } of group.actions) {
        const name = group.name + "-" + action;
        expect(tools.includes(name)).toBe(!["agents-configure", "agents-review"].includes(name));
      }
    }
    expect(
      (await request("/api/v1/services/" + ns + "/tabs/configure", { enabled: false })).status,
    ).toBe(403);
    await control("tabs/configure", { enabled: false });
    expect(await control("tabs/inspect")).toEqual({ enabled: false });
    expect(
      (await request("/api/v1/services/" + ns + "/cache/get", { ...item, owner })).status,
    ).toBe(400);
  });
  test("only one loader wins, stale writes fail and tenants are isolated", async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, () => run("cache/reserve", item)));
    expect(rows.filter((r) => r.lease)).toHaveLength(1);
    const put = { ...item, value: 42, ttl: 60, lease: rows.find((r) => r.lease).lease };
    await run("cache/put", put);
    expect((await run("cache/get", item)).value).toBe(42);
    expect(await run("cache/get", item, foreign.key)).toEqual({ hit: false });
    expect((await request("/api/v1/services/" + ns + "/cache/put", put)).status).toBe(409);
  });
  test("only the holder can release, fences increase and inspection hides the token", async () => {
    const take = () => run("locks/acquire", { ...item, seconds: 30 });
    const rows = await Promise.all(Array.from({ length: 6 }, take));
    expect(rows.filter((r) => r.acquired)).toHaveLength(1);
    const first = rows.find((r) => r.acquired);
    expect(await run("locks/inspect", item)).not.toHaveProperty("lease");
    expect((await run("locks/release", { ...item, lease: first.lease })).released).toBe(true);
    const second = await take();
    expect(second.fence).toBeGreaterThan(first.fence);
    expect((await run("locks/release", { ...item, lease: first.lease })).released).toBe(false);
  });
  test("ordered replay, presence lifecycle, webhook history and explicit rollout", async () => {
    await Promise.all([1, 2, 3].map((value) => run("pubsub/publish", { value })));
    expect((await run("pubsub/read", { after: 1 })).map((r: any) => r.seq)).toEqual([2, 3]);
    await run("presence/heartbeat", { state: "online" });
    expect(await run("presence/list")).toHaveLength(1);
    await run("presence/leave");
    expect(await run("presence/list")).toHaveLength(0);
    expect(await run("webhooks/history")).toEqual([]);
    await run("flags/save", { name: "qa", enabled: true, percent: 0, users: ["member"] });
    expect(await run("flags/evaluate", { name: "qa", user: "member" })).toEqual({ enabled: true });
    expect(await run("flags/evaluate", { name: "qa", user: "other" })).toEqual({ enabled: false });
  });
  test("terminal messages can be redriven once and due schedules are dispatched", async () => {
    const q = "queues/" + ns + "/";
    const job = await send(q + "messages", { value: "test", maxAttempts: 1 });
    const { lease } = await send(q + "claims", {});
    await send(q + "messages/" + job.id + "/retry", { lease });
    expect(await run("dead-letters/list")).toHaveLength(1);
    expect((await control("alerts/status")).sample.deadLetters).toBe(1);
    await run("dead-letters/redrive", { id: job.id });
    expect((await control("alerts/status")).sample.deadLetters).toBe(0);
    expect(await run("dead-letters/list")).toHaveLength(0);
    expect((await send(q + "claims", {})).attempt).toBe(1);
    await run("scheduler/save", { name: "daily", cron: "0 9 * * *", zone: "Asia/Tehran" });
    await mongo
      .db()
      .collection("service_schedules")
      .updateOne({ owner, namespace: ns }, { $set: { next: new Date(Date.now() - 1000) } });
    for (let i = 0; i < 20 && !(await run("scheduler/history")).length; i++) await Bun.sleep(200);
    expect(await run("scheduler/history")).toHaveLength(1);
    await run("scheduler/remove", { name: "daily" });
  }, 10000);
  test("legacy rollout, staged edits, atomic merge and restore keep immutable field audits", async () => {
    const namespace = crypto.randomUUID();
    const path = "services/" + namespace + "/flags/";
    const flags = (action: string, data: unknown = {}) => send(path + action, data);
    const old = { name: "checkout", users: ["beta"], enabled: true, percent: 0 };
    const live = mongo.db().collection<{ _id: string }>("service_flags");
    await live.insertOne({
      _id: JSON.stringify([owner, namespace, old.name]),
      owner,
      namespace,
      ...old,
    });
    const baseline = await flags("checkout", { ref: "main" });
    expect(baseline).toMatchObject({ version: 0, items: [old] });
    const fork = await flags("branch", {
      branch: "release/next",
      from: 0,
      message: "Prepare release",
    });
    expect(fork.version).toBe(1);
    expect(
      (
        await request("/api/v1/" + path + "branch", {
          branch: "release/next",
          from: 0,
          message: "duplicate",
        })
      ).status,
    ).toBe(409);
    const staged = await flags("commit", {
      branch: fork.branch,
      expectedVersion: fork.version,
      message: "Expand audience",
      changes: [
        { ...old, percent: 100 },
        { ...old, name: "second", enabled: false },
      ],
    });
    expect(staged.changed).toBe(2);
    const who = { name: old.name, user: "visitor" };
    expect((await flags("evaluate", who)).enabled).toBe(false);
    expect((await flags("preview", { version: staged.version, ...who })).enabled).toBe(true);
    const current = await control(
      "flags/commit",
      {
        branch: "main",
        expectedVersion: 0,
        message: "Invite users",
        changes: [{ ...old, users: ["vip"] }],
      },
      namespace,
    );
    const merge = await flags("merge", {
      branch: "main",
      expectedVersion: current.version,
      source: fork.branch,
      sourceVersion: staged.version,
      message: "Go live",
    });
    expect((await flags("checkout", { ref: "main" })).items[0]).toEqual({
      ...old,
      users: ["vip"],
      percent: 100,
    });
    expect((await flags("evaluate", who)).enabled).toBe(true);
    const audit = await flags("audit", { version: merge.version });
    expect(audit).toMatchObject({
      actor: client._id,
      via: "api",
      action: "merge",
      parent: current.version,
      mergedFrom: staged.version,
    });
    expect(audit.items[0].fields).toEqual([{ field: "percent", before: 0, after: 100 }]);
    expect(await flags("audit", { version: current.version })).toMatchObject({
      actor: admin._id,
      via: "admin",
      items: [{ fields: [{ field: "users", before: ["beta"], after: ["vip"] }] }],
    });
    const restore = await flags("restore", {
      branch: "main",
      expectedVersion: merge.version,
      from: 0,
      message: "Rollback",
    });
    expect(restore.version).toBeGreaterThan(merge.version);
    expect(await flags("checkout", { ref: 0 })).toEqual(baseline);
    expect((await flags("checkout", { ref: merge.version })).items).toHaveLength(2);
    expect((await flags("checkout", { ref: "main" })).items).toEqual([old]);
    expect(await flags("audit", { version: merge.version })).toEqual(audit);
    expect((await flags("diff", { from: restore.version, to: 0 })).total).toBe(0);
    expect((await flags("history", { name: "second" })).items.map((c: any) => c.version)).toEqual([
      restore.version,
      merge.version,
      staged.version,
    ]);
    const deletion = await flags("remove", { name: "checkout" });
    expect((await flags("audit", { version: deletion.version })).items[0]).toMatchObject({
      action: "removed",
      fields: [
        { field: "enabled", before: true, after: null },
        { field: "percent", before: 0, after: null },
        { field: "users", before: ["beta"], after: null },
      ],
    });
    expect(
      (await request("/api/v1/" + path + "checkout", { ref: merge.version }, foreign.key)).status,
    ).toBe(404);
  });
  test("concurrent writers cannot clobber a head or partially merge conflicting fields", async () => {
    const path = "services/" + crypto.randomUUID() + "/flags/";
    const flags = (action: string, data: unknown) => send(path + action, data);
    const flag = { name: "search", enabled: true, percent: 10, users: [] };
    const start = await flags("save", flag);
    const fork = await flags("branch", { branch: "staging", from: start.version, message: "Test" });
    const commit = { branch: "main", expectedVersion: start.version, message: "Change percentage" };
    const responses = await Promise.all(
      [20, 30].map((percent) =>
        request("/api/v1/" + path + "commit", { ...commit, changes: [{ ...flag, percent }] }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const previous = await flags("checkout", { ref: "main" });
    const staged = await flags("commit", {
      ...commit,
      branch: fork.branch,
      expectedVersion: fork.version,
      changes: [
        { ...flag, percent: 40 },
        { ...flag, name: "new" },
      ],
    });
    const merge = {
      ...commit,
      expectedVersion: previous.version,
      source: fork.branch,
      sourceVersion: staged.version,
    };
    expect((await request("/api/v1/" + path + "merge", merge)).status).toBe(409);
    expect(
      (await request("/api/v1/" + path + "merge", { ...merge, sourceVersion: fork.version }))
        .status,
    ).toBe(409);
    expect(
      (
        await request("/api/v1/" + path + "commit", {
          ...commit,
          expectedVersion: previous.version,
          changes: [flag, flag],
        })
      ).status,
    ).toBe(400);
    expect(await flags("checkout", { ref: "main" })).toEqual(previous);
    expect((await flags("history", {})).items).toHaveLength(5);
    expect(await flags("list", {})).toHaveLength(1);
  });
  test("flag MCP commits are audited, paginated and private to management keys", async () => {
    const namespace = crypto.randomUUID(),
      path = "services/" + namespace + "/flags/";
    const changes = Array.from({ length: 12 }, (_, i) => ({
      name: "flag" + i,
      enabled: true,
      percent: i,
    }));
    const call = await request("/mcp", {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "flags-commit",
        arguments: { namespace, branch: "main", expectedVersion: 0, message: "From MCP", changes },
      },
    });
    expect(await call.text()).not.toContain('"isError":true');
    const page = await send(path + "audit", { version: 1 });
    expect(page).toMatchObject({ via: "mcp", actor: client._id, total: 12, next: 10 });
    expect((await send(path + "audit", { version: 1, offset: page.next })).items).toHaveLength(2);
    expect((await send(path + "history", { before: 1 })).items[0].version).toBe(0);
    const reader = make(tenant);
    reader.scopes = '["flags:read"]';
    const keys = mongo.db().collection<{ _id: string }>("api_keys");
    await keys.insertOne(reader);
    try {
      expect(
        (await request("/api/v1/" + path + "checkout", { ref: "main" }, reader.key)).status,
      ).toBe(403);
      expect((await request("/api/v1/" + path + "audit", { version: 1 }, reader.key)).status).toBe(
        403,
      );
      expect(
        (await request("/api/v1/" + path + "evaluate", { name: "flag1", version: 1 }, reader.key))
          .status,
      ).toBe(400);
    } finally {
      await keys.deleteOne({ _id: reader._id });
    }
  });
  test("atomic budgets and versioned KV validation", async () => {
    const charge = () => run("rate-limiter/consume", { subject: "test", limit: 1, seconds: 3600 });
    expect((await Promise.all([charge(), charge()])).filter((r) => r.allowed)).toHaveLength(1);
    const schema = {
      type: "object",
      properties: { stock: { type: "integer" } },
      required: ["stock"],
      additionalProperties: false,
    };
    expect((await run("schema/publish", { schema, expectedVersion: 0 })).version).toBe(1);
    expect(
      (await request("/api/v1/services/" + ns + "/schema/publish", { schema, expectedVersion: 0 }))
        .status,
    ).toBe(409);
    const path = "kv/" + ns + "/keys/product";
    expect(
      (await request("/api/v1/" + path, { value: { stock: "wrong" } }, client.key, "PUT")).status,
    ).toBe(400);
    await send(path, { value: { stock: 2 } }, client.key, "PUT");
  });
  test("a delegated browser uses the signed identity and only its granted rooms", async () => {
    const app = make(tenant);
    app.metadata = JSON.stringify({
      access: { backendNamespaces: { "flags:read": [ns], "pubsub:read": [ns] } },
    });
    const keys = mongo.db().collection<{ _id: string }>("api_keys");
    await keys.insertOne(app);
    try {
      await run("flags/save", {
        name: "session",
        enabled: true,
        percent: 0,
        users: ["someone-else"],
      });
      const { token } = await send("client-sessions", {}, app.key);
      expect(await run("flags/evaluate", { name: "session", user: "someone-else" }, token)).toEqual(
        { enabled: false },
      );
      expect(
        (await request("/api/v1/services/other/pubsub/read", { after: 0 }, token)).status,
      ).toBe(403);
      expect(
        (await request("/api/v1/services/" + ns + "/pubsub/publish", { value: 1 }, token)).status,
      ).toBe(403);
      expect((await request("/api/v1/services/" + ns + "/cache/get", item, token)).status).toBe(
        403,
      );
    } finally {
      await keys.deleteOne({ _id: app._id });
    }
  });
  test("scope checks enforce namespace grants", async () => {
    const restricted = make(tenant);
    restricted.metadata = JSON.stringify({ access: { backendNamespaces: { "cache:read": [ns] } } });
    const keys = mongo.db().collection<{ _id: string }>("api_keys");
    await keys.insertOne(restricted);
    try {
      expect((await request("/api/v1/services/other/cache/get", item, restricted.key)).status).toBe(
        403,
      );
      expect(
        (await request("/api/v1/services/" + ns + "/cache/get", item, restricted.key)).ok,
      ).toBe(true);
    } finally {
      await keys.deleteOne({ _id: restricted._id });
    }
  });
  test("one-time MCP approval binds headers and arguments and records outcomes", async () => {
    const tool = "cache-get";
    await control("agents/configure", { keyId: client._id, allowed: [tool], approval: [tool] });
    const call = async (branch = "main") =>
      (
        await request(
          "/mcp",
          {
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: { name: tool, arguments: { namespace: ns, ...item } },
          },
          client.key,
          "POST",
          branch,
        )
      ).text();
    expect(await call()).toContain("Human approval required");
    const [ticket] = await control("agents/pending");
    await control("agents/review", { id: ticket._id, approve: true });
    expect(await call("other")).toContain("Human approval required");
    expect(await call()).not.toContain('"isError":true');
    expect(await call()).toContain("Human approval required");
    expect((await control("alerts/status")).sample.calls).toBeGreaterThan(0);
  });
  test("per-IP limits permit the first call and return 429 on overflow", async () => {
    await control("rate-limiter/save", { dimension: "ip", limit: 1, seconds: 3600 });
    try {
      await Bun.sleep(1100);
      await run("cache/get", item);
      expect((await request("/api/v1/services/" + ns + "/cache/get", item)).status).toBe(429);
    } finally {
      await mongo.db().collection("service_limits").deleteMany({ owner });
      await Bun.sleep(1100);
    }
  });
  test.skipIf(!process.env.TEST_STORAGE)(
    "private signed multipart upload and isolated download",
    async () => {
      const file = { name: "qa.txt" };
      const upload = { ...file, ...(await run("storage/begin", file)) };
      try {
        const part = await run("storage/part", { ...upload, number: 1 });
        const response = await fetch(part.url, { method: "PUT", body: "qa" });
        expect(response.ok).toBe(true);
        await run("storage/complete", {
          ...upload,
          parts: [{ number: 1, etag: response.headers.get("etag") }],
        });
        expect((await run("storage/list")).items).toHaveLength(1);
        expect((await run("storage/list", {}, foreign.key)).items).toHaveLength(0);
        expect(await (await fetch((await run("storage/download", file)).url)).text()).toBe("qa");
      } finally {
        await run("storage/remove", file);
      }
    },
  );
  test.skipIf(!process.env.TEST_RECOVERY)(
    "point in time preview isolates previous KV state",
    async () => {
      const path = "kv/" + ns + "/keys/history";
      await send(path, { value: { stock: 11 } }, client.key, "PUT");
      const at = new Date(Math.ceil((Date.now() + 1) / 1000) * 1000);
      await Bun.sleep(+at - Date.now() + 100);
      await send(path, { value: { stock: 22 } }, client.key, "PUT");
      const { id } = await control("recovery/preview", { at: at.toISOString() }, "default");
      const data = await control("recovery/inspect", { id, kind: "kv", offset: 0 }, "default");
      expect(data.items).toContainEqual(expect.objectContaining({ key: "history", namespace: ns }));
      const restored = await control("recovery/restore", { id, name: "Recovered QA" }, "default");
      expect(restored.projectId).toBeTruthy();
      expect(restored.projectId).not.toBe("default");
      const entries = mongo.db().collection("kv_entries");
      const restoredOwner = JSON.stringify([tenant, restored.projectId]);
      const read = async (owner: string) => {
        const row = await entries.findOne({ owner, namespace: ns, key: "history" });
        return JSON.parse(openValue(tenant, row!.json));
      };
      expect(await read(restoredOwner)).toEqual({ stock: 11 });
      expect(await read(owner)).toEqual({ stock: 22 });
      await entries.deleteMany({ owner: restoredOwner });
      await mongo
        .db()
        .collection<{ _id: string }>("projects")
        .deleteOne({ _id: restored.projectId, tenantId: tenant });
      await mongo
        .db()
        .collection<{ _id: string }>("project_backup_previews")
        .deleteOne({ _id: id, tenant });
    },
    15000,
  );
});
