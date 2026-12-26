import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
export type Update = {
  id: string;
  stage: "investigating" | "mitigating" | "maintenance" | "resolved";
  note: string;
  version: number;
};
export function incidents(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    budget: (input: { hours: number; target: number }) =>
      client.adminService<{
        total: number;
        failed: number;
        availability: number | null;
        burn: number | null;
        remaining: number;
      }>(namespace, "incidents", "budget", input),
    timeline: (input: { id: string }) =>
      client.adminService<(Update & { at: string; actor: string })[]>(
        namespace,
        "incidents",
        "timeline",
        input,
      ),
    update: (input: Update) =>
      client.adminService<{ version: number }>(namespace, "incidents", "update", input),
  };
}
