import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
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
    stage: (input: { id: string; selection: "kv" | "objects" | "sync" | "all" }) =>
      client.adminService<Summary & { id: string }>(namespace, "backup", "stage", input),
  };
}
