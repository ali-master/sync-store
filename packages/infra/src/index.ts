import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Manifest = {
  policy: { roles: unknown[]; bindings: { principal: string; roles: string[] }[] };
};
export function infra(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    plan: (input: Manifest) =>
      client.adminService<{ digest: string; changed: string[]; version: number }>(
        namespace,
        "infra",
        "plan",
        input,
      ),
    apply: (input: Manifest & { digest: string }) =>
      client.adminService<{ version: number }>(namespace, "infra", "apply", input),
  };
}
import { parse } from "yaml";
export function manifest(source: string): Manifest {
  if (source.length > 131072) throw new Error("Manifest too large");
  const value = parse(source, { schema: "core", maxAliasCount: 0, uniqueKeys: true });
  if (!value?.policy || !Array.isArray(value.policy.roles) || !Array.isArray(value.policy.bindings))
    throw new Error("Expected policy manifest");
  return value;
}

export type ReviewedPolicy = Manifest & { digest: string };
/** Pulumi dynamic resource provider. Resolve the admin credential at deployment, outside serialized state. */
export function pulumiPermissions(origin: string) {
  function client() {
    const apiKey = process.env.SYNC_STORE_KEY;
    if (!apiKey) throw Error("Set SYNC_STORE_KEY for the deployment process");
    return new ServerStorageClient({ serverUrl: origin, apiKey });
  }
  async function apply(input: ReviewedPolicy) {
    const { version } = await client().adminService<{ version: number }>(
      "default",
      "infra",
      "apply",
      input,
    );
    return { outs: { ...input, version } };
  }
  return {
    async create(input: ReviewedPolicy) {
      return { id: origin + "/permissions", ...(await apply(input)) };
    },
    async read(id: string, props: ReviewedPolicy) {
      if (id !== origin + "/permissions") throw Error("Provider origin changed");
      const state = await client().adminService<Manifest & { version: number }>(
        "default",
        "permissions",
        "show",
        {},
      );
      return { id, props: { ...props, policy: state.policy, version: state.version } };
    },
    async diff(_id: string, old: ReviewedPolicy, next: ReviewedPolicy) {
      const changed =
        old.digest !== next.digest || JSON.stringify(old.policy) !== JSON.stringify(next.policy);
      return { changes: changed };
    },
    async update(id: string, _old: ReviewedPolicy, next: ReviewedPolicy) {
      if (id !== origin + "/permissions") throw Error("Provider origin changed");
      return apply(next);
    },
  };
}
