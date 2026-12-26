import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export function createCache(options: ServerStorageOptions & { namespace?: string }) {
  const client = new ServerStorageClient(options);
  const path = "/services/" + encodeURIComponent(options.namespace ?? "default") + "/cache/";
  const get = <T>(key: string) =>
    client.request<{ hit: false } | { hit: true; value: T; expiresAt: string }>(
      "POST",
      path + "get",
      { key },
    );
  const put = <T>(key: string, value: T, ttl: number) =>
    client.request("POST", path + "put", { key, value, ttl });
  const invalidate = (key: string) => client.request("POST", path + "invalidate", { key });
  async function getOrSet<T>(key: string, load: () => Promise<T>, { ttl }: { ttl: number }) {
    const deadline = Date.now() + 32000;
    for (let delay = 50; Date.now() < deadline; delay = Math.min(1000, delay * 2)) {
      const cached = await get<T>(key);
      if (cached.hit) return cached.value;
      const { lease } = await client.request<{ lease?: string }>("POST", path + "reserve", { key });
      if (!lease) {
        await new Promise((r) => setTimeout(r, delay + Math.random() * delay));
        continue;
      }
      try {
        const value = await load();
        await client.request("POST", path + "put", { key, value, ttl, lease });
        return value;
      } catch (error) {
        await client.request("POST", path + "invalidate", { key, lease }).catch(() => {});
        throw error;
      }
    }
    throw new Error("Cache loader timed out");
  }
  return { get, put, invalidate, getOrSet };
}
