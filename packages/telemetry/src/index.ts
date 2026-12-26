import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Span = {
  traceId: string;
  spanId?: string;
  slow?: boolean;
  at: string;
  elapsed: number;
  failed: boolean;
  name: string;
  via: string;
};
export function telemetry(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    recent: (input: { ms: number }) =>
      client.adminService<Span[]>(namespace, "telemetry", "recent", input),
    trace: (input: { traceId: string }) =>
      client.adminService<Span[]>(namespace, "telemetry", "trace", input),
  };
}
