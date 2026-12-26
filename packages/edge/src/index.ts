import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Policy = { keys: string[]; fresh: number; stale: number };
export function edge(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    policy: () => client.adminService<Policy>(namespace, "edge", "policy", {}),
    publish: (input: Policy) => client.adminService<Policy>(namespace, "edge", "publish", input),
    fetch: (input: { key: string }) =>
      client.request<Snapshot>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/edge/fetch",
        input,
      ),
  };
}

type Snapshot = { value: unknown; fresh: number; stale: number; expiresAt: string | null };
type CacheEntry = { snapshot: Snapshot; at: number };
type EdgeStore = {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, opts: { expirationTtl: number }) => Promise<unknown>;
  delete: (key: string) => Promise<unknown>;
};
export function cachedReader(
  source: { fetch: (v: { key: string }) => Promise<Snapshot> },
  store: EdgeStore,
  partition: string,
) {
  const pending = new Map<string, Promise<unknown>>();
  return async (key: string, ctx: { waitUntil: (work: Promise<unknown>) => void }) => {
    const id = JSON.stringify([partition, key]);
    const text = await store.get(id);
    const cached: CacheEntry | undefined = text ? JSON.parse(text) : undefined;
    const age = cached ? (Date.now() - cached.at) / 1000 : Infinity;
    const valid =
      cached && (!cached.snapshot.expiresAt || Date.parse(cached.snapshot.expiresAt) > Date.now());
    if (valid && age < cached.snapshot.fresh) return cached.snapshot.value;
    let request = pending.get(id);
    if (!request) {
      request = source
        .fetch({ key })
        .then(async (snapshot) => {
          const ttl = snapshot.fresh + snapshot.stale;
          if (ttl)
            await store.put(id, JSON.stringify({ snapshot, at: Date.now() }), {
              expirationTtl: Math.max(ttl, 60),
            });
          else await store.delete(id);
          return snapshot.value;
        })
        .catch(async (error) => {
          await store.delete(id);
          throw error;
        })
        .finally(() => pending.delete(id));
      pending.set(id, request);
    }
    if (valid && age < cached.snapshot.fresh + cached.snapshot.stale) {
      ctx.waitUntil(request);
      return cached.snapshot.value;
    }
    return request;
  };
}

/** Workers fetch handler. Check the caller before touching either cache or origin. */
export function edgeHandler(
  read: ReturnType<typeof cachedReader>,
  authorize: (request: Request, key: string) => Promise<boolean>,
) {
  return async (request: Request, ctx: Parameters<typeof read>[1]) => {
    const key = new URL(request.url).pathname.slice(1);
    const headers = { "Cache-Control": "private, no-store" };
    if (request.method !== "GET") return new Response(null, { status: 405, headers });
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(key) || !(await authorize(request, key)))
      return new Response(null, { status: 403, headers });
    return Response.json(await read(key, ctx), { headers });
  };
}
