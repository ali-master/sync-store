import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Document<T> = { id: string; tag: string; version: number; value: T };
export function database<T = Record<string, unknown>>(
  options: ServerStorageOptions & { namespace: string },
) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    list: (input: { after: number; tag?: string; waitMs?: number }) =>
      client.request<{ items: (Document<T> & { seq: number })[]; next: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/database/list",
        input,
      ),
    aggregate: (input: { limit: number }) =>
      client.request<{ tag: string; count: number }[]>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/database/aggregate",
        input,
      ),
    count: (input: { tag: string }) =>
      client.request<{ count: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/database/count",
        input,
      ),
    put: (input: Document<T>) =>
      client.request<{ version: number; seq: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/database/put",
        input,
      ),
  };
}

export async function* watch<T>(
  client: ReturnType<typeof database<T>>,
  signal: AbortSignal,
  after = 0,
) {
  while (!signal.aborted) {
    const page = await client.list({ after, waitMs: 1500 });
    for (const row of page.items) {
      if (signal.aborted) return;
      yield row;
    }
    after = page.next;
    if (page.items.length === 0 && !signal.aborted)
      await new Promise<void>((resolve) => {
        function stop() {
          clearTimeout(timer);
          signal.removeEventListener("abort", stop);
          resolve();
        }
        const timer = setTimeout(stop, 50);
        signal.addEventListener("abort", stop, { once: true });
      });
  }
}
