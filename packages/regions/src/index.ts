import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Routing = {
  automatic?: boolean;
  leaseUntil?: string;
  version: number;
  primary: string | null;
  local: string;
  allowed: string[];
};
export type Change = { key: string; counter: number; source: string; value: unknown };
export function regions(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    status: () => client.adminService<Routing>(namespace, "regions", "status", {}),
    configure: (input: Routing) =>
      client.adminService<{ version: number }>(namespace, "regions", "configure", input),
    write: (input: { key: string; value: unknown }) =>
      client.adminService<{ counter: number; source: string; applied: boolean }>(
        namespace,
        "regions",
        "write",
        input,
      ),
    pull: (input: { key: string; peer: string }) =>
      client.adminService<{ record: Change | null }>(namespace, "regions", "pull", input),
    merge: (input: Change) =>
      client.adminService<{ applied: boolean }>(namespace, "regions", "merge", input),
  };
}
export async function replicate(
  key: string,
  from: ReturnType<typeof regions>,
  to: ReturnType<typeof regions>,
) {
  const { local } = await to.status();
  const { record } = await from.pull({ key, peer: local });
  if (!record) return { applied: false };
  return to.merge(record);
}

/** Race only trusted deployment endpoints. Never fan out a write or replay an ambiguous response. */
export async function nearest(peers: ReturnType<typeof regions>[], writable = false) {
  if (!peers.length || peers.length > 16) throw new Error("Supply one to sixteen regional clients");
  return Promise.any(
    peers.map(async (peer) => {
      const policy = await peer.status();
      if (!policy.allowed.includes(policy.local)) throw new Error("Unapproved region");
      if (
        writable &&
        policy.primary &&
        policy.primary !== policy.local &&
        !(policy.automatic && policy.leaseUntil && Date.parse(policy.leaseUntil) <= Date.now())
      )
        throw new Error("Standby");
      return peer;
    }),
  );
}
