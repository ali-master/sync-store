import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export interface CapacityReport {
  start: string;
  end: string;
  threshold: number;
  peak: number;
  hoursAtCapacity: number;
  items: {
    hour: string;
    requests: number;
    errors: number;
    rejected: number;
    overThreshold: boolean;
  }[];
}
/** Inspect project traffic without changing the project's enforced limits. */
export function capacity(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  return {
    report: (input: { hours: number; threshold: number }) =>
      client.adminService<CapacityReport>("project", "capacity", "report", input),
  };
}
