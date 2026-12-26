import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Binding = { keyId: string; provider: "oidc" | "spiffe"; subject: string };
export function workloadIdentity(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    list: () =>
      client.adminService<(Binding & { _id: string })[]>(
        namespace,
        "workload-identity",
        "list",
        {},
      ),
    bind: (input: Binding) =>
      client.adminService<{ id: string }>(namespace, "workload-identity", "bind", input),
    revoke: (input: { id: string }) =>
      client.adminService<{ revoked: boolean }>(namespace, "workload-identity", "revoke", input),
  };
}
export function workloadKey(id: string, jwt?: string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || (jwt !== undefined && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)))
    throw new Error("Invalid workload credential");
  return "ss_workload." + id + (jwt ? "." + jwt : "");
}
