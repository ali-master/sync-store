import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Embedding = { model: string; tag: string; vector: number[]; text: string };
export function vector(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    upsert: (input: Embedding & { id: string }) =>
      client.request<{ indexed: string }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/vector/upsert",
        input,
      ),
    nearest: (input: Embedding & { limit: number; candidates?: string[] }) =>
      client.request<{
        items: { id: string; text: string; score: number }[];
        scanned: number;
        atLimit: boolean;
      }>("POST", "/services/" + encodeURIComponent(namespace) + "/vector/nearest", input),
  };
}
