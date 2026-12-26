import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Account = { userName: string; active: boolean };
export type Group = { displayName: string; members: { value: string }[] };
export type Resource = { id: string } & (Account | Group);
export function identity(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    list: (input: { kind: "Users" | "Groups"; startIndex: number }) =>
      client.adminService<{ Resources: Resource[]; totalResults: number }>(
        namespace,
        "identity",
        "list",
        input,
      ),
    sync: (input: { kind: "Users"; entry: Account } | { kind: "Groups"; entry: Group }) =>
      client.adminService<Resource>(namespace, "identity", "sync", input),
    status: (input: { id: string; active: boolean }) =>
      client.adminService<Resource>(namespace, "identity", "status", input),
  };
}
