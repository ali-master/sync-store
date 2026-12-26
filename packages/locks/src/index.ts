import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export function createLock(options: ServerStorageOptions & { namespace?: string }) {
  const client = new ServerStorageClient(options);
  const path = "/services/" + encodeURIComponent(options.namespace ?? "default") + "/locks/";
  const acquire = (key: string, seconds = 30) =>
    client.request<
      { acquired: false } | { acquired: true; lease: string; fence: number; until: string }
    >("POST", path + "acquire", { key, seconds });
  const release = (key: string, lease: string) =>
    client.request<{ released: boolean }>("POST", path + "release", { key, lease });
  const renew = (key: string, lease: string, seconds = 30) =>
    client.request<{ renewed: boolean }>("POST", path + "renew", { key, lease, seconds });
  async function runExclusive<T>(
    key: string,
    work: (lock: { fence: number; until: string; lease: string }) => Promise<T>,
    seconds = 30,
  ) {
    const result = await acquire(key, seconds);
    if (!result.acquired) throw new Error("Lock is busy");
    try {
      return await work(result);
    } finally {
      await release(key, result.lease);
    }
  }
  return { acquire, renew, release, runExclusive };
}
