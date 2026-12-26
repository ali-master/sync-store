import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Query = {
  subject: string;
  kind: "short" | "long" | "episodic";
  text: string;
  embedding?: number[];
  model?: string;
};
export function memory(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    remember: (input: Query & { seconds: number }) =>
      client.request<{ id: string; expires: string }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/memory/remember",
        input,
      ),
    recall: (input: Query) =>
      client.request<{ id: string; text: string; score: number; at: string }[]>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/memory/recall",
        input,
      ),
    purge: (input: { subject: string; confirm: string }) =>
      client.request<{ deleted: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/memory/purge",
        input,
      ),
    forget: (input: Pick<Query, "subject" | "kind"> & { id: string }) =>
      client.request<{ deleted: boolean }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/memory/forget",
        input,
      ),
  };
}
