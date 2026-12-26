import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Replay = { branch: string; expected: string; revision: string };
export type Revision = { tip: string };
export type Proposal = { branch: string; source: string; target: string };
export function versionControl(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    propose: (input: Proposal) =>
      client.adminService<{ changes: number; conflicts: string[] }>(
        namespace,
        "version-control",
        "propose",
        input,
      ),
    proposals: () =>
      client.adminService<
        (Proposal & { author: string; at: string; reviewer?: string; merged?: string })[]
      >(namespace, "version-control", "proposals", {}),
    history: (input: { branch: string; before?: string }) =>
      client.adminService<{
        items: { revision: string; parent: string; message: string; actor: string }[];
        next: string | null;
      }>(namespace, "version-control", "history", input),
    snapshot: (input: { revision: string }) =>
      client.adminService<{ resources: Record<string, unknown> }>(
        namespace,
        "version-control",
        "snapshot",
        input,
      ),
    cherryPick: (input: Replay) =>
      client.adminService<Revision>(namespace, "version-control", "cherry-pick", input),
    revert: (input: Replay) =>
      client.adminService<Revision>(namespace, "version-control", "revert", input),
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
