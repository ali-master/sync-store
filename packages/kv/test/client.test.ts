import { expect, test } from "bun:test";
import { createKV, ServerStorageError } from "../src";

test("KV sends encoded keys, TTL and cursors to the scoped HTTP endpoint", async () => {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      expect(request.headers.get("x-api-key")).toBe("backend");
      const { pathname, search } = new URL(request.url);
      calls.push({
        method: request.method,
        path: pathname + search,
        body: await request.json().catch(() => null),
      });
      if (pathname.endsWith("/missing"))
        return Response.json({ message: "missing" }, { status: 404 });
      if (pathname.endsWith("/forbidden"))
        return Response.json({ message: "denied" }, { status: 403 });
      const key = "a/😀";
      const meta = { key, expiresAt: null };
      const payload =
        request.method === "POST"
          ? { entries: [{ ...meta, value: null }, null] }
          : pathname.endsWith("/keys")
            ? { keys: [meta], nextCursor: null }
            : request.method === "DELETE"
              ? { deleted: true }
              : request.method === "PUT"
                ? meta
                : { ...meta, value: null };
      return Response.json({ payload });
    },
  });
  try {
    const kv = createKV({ serverUrl: server.url.origin, apiKey: "backend", namespace: "catalog" });
    expect(await kv.put("a/😀", null, { ttlSeconds: 30 })).toEqual({
      key: "a/😀",
      expiresAt: null,
    });
    expect(await kv.get("a/😀")).toEqual({ key: "a/😀", value: null, expiresAt: null });
    expect(await kv.delete("a/😀")).toEqual({ deleted: true });
    expect((await kv.list({ prefix: "a/", cursor: "a/1", limit: 3 })).keys.length).toBe(1);
    expect(await kv.get("missing")).toBeNull();
    await expect(kv.get("forbidden")).rejects.toBeInstanceOf(ServerStorageError);
    expect(calls.slice(0, 3).map((call) => call.path)).toEqual(
      Array(3).fill("/api/v1/kv/catalog/keys/a%2F%F0%9F%98%80"),
    );
    expect(calls[0].body).toEqual({ value: null, ttlSeconds: 30 });
    expect(calls[3].path).toBe("/api/v1/kv/catalog/keys?prefix=a%2F&cursor=a%2F1&limit=3");
    await expect(kv.get("..")).rejects.toThrow("Invalid KV key");
    await expect(kv.put("invalid", NaN)).rejects.toThrow();
    expect(await kv.getMany(["a/😀", "missing"])).toEqual([
      { key: "a/😀", expiresAt: null, value: null },
      null,
    ]);
    expect(calls[6]).toEqual({
      method: "POST",
      path: "/api/v1/kv/catalog/keys",
      body: { keys: ["a/😀", "missing"] },
    });
    await expect(kv.getMany([])).rejects.toThrow("1 to 32");
    await expect(kv.getMany(["bad\u0000"])).rejects.toThrow("Invalid KV key");
    expect(calls).toHaveLength(7);
  } finally {
    server.stop(true);
  }
});
