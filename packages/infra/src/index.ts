import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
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
