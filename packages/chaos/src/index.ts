import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Plan = {
  fault: "redis" | "socket" | "replica" | "network";
  outageMs: number;
  latencyMs: number;
  timeoutMs: number;
  attempts: number;
};
export type Drill = {
  recovered: boolean;
  verified?: boolean;
  duplicateAttempts?: number;
  elapsed: number;
  attempts: {
    attempt: number;
    elapsed: number;
    delivered: boolean;
    applied: number;
    lostAck: boolean;
  }[];
};
export function chaos(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    simulate: (input: Plan) => client.adminService<Drill>(namespace, "chaos", "simulate", input),
    history: () =>
      client.adminService<(Drill & { plan: Plan; at: string })[]>(
        namespace,
        "chaos",
        "history",
        {},
      ),
  };
}
