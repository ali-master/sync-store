import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Subject = { name: string; segment: string; subject: string };
export type Status = { active: boolean };
export function experiments(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    launch: (input: {
      name: string;
      segment: string;
      variants: string[];
      rollout: number;
      minSamples: number;
      maxFailureRate: number;
    }) => client.adminService<Status>(namespace, "experiments", "launch", input),
    assign: (input: Subject) =>
      client.request<{ variant: string; enrolled: boolean }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/experiments/assign",
        input,
      ),
    record: (input: Subject & { outcome: "converted" | "failed" | "neutral" }) =>
      client.request<Status>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/experiments/record",
        input,
      ),
    report: (input: { name: string }) =>
      client.adminService<
        Status & {
          stopReason: "safety" | "manual" | null;
          items: {
            variant: string;
            exposed: number;
            failed: number;
            converted: number;
            conversion: number | null;
            comparison: { difference: number; zScore: number; significant: boolean } | null;
          }[];
        }
      >(namespace, "experiments", "report", input),
    stop: (input: { name: string }) =>
      client.adminService<Status>(namespace, "experiments", "stop", input),
  };
}
