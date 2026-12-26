import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Summary = {
  capturedAt: string;
  kv: number;
  sync: number;
  branches: number;
  objects: number;
};
export function backup(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    offsite: (input: { id: string }) =>
      client.adminService<Summary & { digest: string }>(namespace, "backup", "offsite", input),
    drill: (input: { digest: string }) =>
      client.adminService<Summary & { id: string; stageMs: number; ageMs: number }>(
        namespace,
        "backup",
        "drill",
        input,
      ),
    history: () =>
      client.adminService<{ _id: string; at: string }[]>(namespace, "backup", "history", {}),
    capture: () =>
      client.adminService<Summary & { id: string }>(namespace, "backup", "capture", {}),
    verify: (input: { id: string }) =>
      client.adminService<Summary & { verificationMs: number; ageMs: number }>(
        namespace,
        "backup",
        "verify",
        input,
      ),
    stage: (input: {
      sourceNamespace?: string;
      id: string;
      selection: "kv" | "objects" | "sync" | "all";
    }) => client.adminService<Summary & { id: string }>(namespace, "backup", "stage", input),
  };
}
