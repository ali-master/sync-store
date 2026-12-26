import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Definition = {
  id: string;
  release: string;
  steps: { name: string; approval: boolean; attempts: number }[];
};
export type Run = Definition & {
  version: number;
  state: string;
  index: number;
  attempt: number;
  available: string;
  claim?: { worker: string; until: string };
};
export function workflows(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    inspect: (input: { id: string }) =>
      client.adminService<Run>(namespace, "workflows", "inspect", input),
    start: (input: Definition) => client.adminService<Run>(namespace, "workflows", "start", input),
    claim: (input: { id: string; version: number; worker: string; seconds: number }) =>
      client.adminService<Run>(namespace, "workflows", "claim", input),
    advance: (input: {
      worker?: string;
      id: string;
      version: number;
      result: "success" | "error" | "approve" | "reject";
    }) => client.adminService<Run>(namespace, "workflows", "advance", input),
  };
}
