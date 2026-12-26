import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
export type Revision = { tip: string };
export type Proposal = { branch: string; source: string; target: string };
export function versionControl(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    checkout: (input: { branch: string }) =>
      client.adminService<Revision & { resources: Record<string, unknown> }>(
        namespace,
        "version-control",
        "checkout",
        input,
      ),
    branch: (input: { branch: string }) =>
      client.adminService<Revision>(namespace, "version-control", "branch", input),
    commit: (input: {
      branch: string;
      expected: string;
      message: string;
      resources: Record<string, unknown>;
    }) => client.adminService<Revision>(namespace, "version-control", "commit", input),
    diff: (input: Proposal) =>
      client.adminService<{ path: string; before?: unknown; after?: unknown; conflict: boolean }[]>(
        namespace,
        "version-control",
        "diff",
        input,
      ),
    merge: (input: Proposal) =>
      client.adminService<Revision>(namespace, "version-control", "merge", input),
  };
}
