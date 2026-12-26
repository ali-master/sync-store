import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Hit = { id: string; text: string; facet: string; highlights: string[]; score: number };
export function search(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    stats: () =>
      client.request<{ queries: number; empty: number; truncated: number; results: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/search/stats",
        {},
      ),
    index: (input: { id: string; text: string; facet: string }) =>
      client.request<{ indexed: string }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/search/index",
        input,
      ),
    query: (input: { q: string; facet?: string }) =>
      client.request<{ items: Hit[]; facets: Record<string, number>; truncated: boolean }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/search/query",
        input,
      ),
  };
}
