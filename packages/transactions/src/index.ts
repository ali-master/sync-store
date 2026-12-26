import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Receipt = { compensatedBy?: string; job: string; sequence: number };
export function transactions(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    status: (input: { id: string }) =>
      client.adminService<{ receipt: Receipt | null }>(namespace, "transactions", "status", input),
    commit: (input: {
      id: string;
      compensates?: string;
      entries: { key: string; value: unknown }[];
      message: unknown;
      event: unknown;
    }) =>
      client.adminService<Receipt & { replayed: boolean }>(
        namespace,
        "transactions",
        "commit",
        input,
      ),
  };
}
