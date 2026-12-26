import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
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
};
export function workflows(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    inspect: (input: { id: string }) =>
      client.adminService<Run>(namespace, "workflows", "inspect", input),
    start: (input: Definition) => client.adminService<Run>(namespace, "workflows", "start", input),
    advance: (input: {
      id: string;
      version: number;
      result: "success" | "error" | "approve" | "reject";
    }) => client.adminService<Run>(namespace, "workflows", "advance", input),
  };
}
