import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Circuit = {
  name: string;
  currentRequests: number;
  queueLength: number;
  errors: number;
  rejected: number;
  open: boolean;
  capacity: number;
};
export function resilience(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    status: () => client.adminService<Circuit[]>(namespace, "resilience", "status", {}),
    reset: (input: { name: string }) =>
      client.adminService<{ reset: boolean }>(namespace, "resilience", "reset", input),
  };
}
