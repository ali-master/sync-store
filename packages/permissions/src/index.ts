import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Rule = {
  effect: "allow" | "deny";
  scope: string;
  targetNamespace?: string;
  prefix?: string;
  cidr?: string;
  country?: string;
  hours?: number[];
  device?: string;
};
export type Policy = {
  roles: { name: string; inherits: string[]; rules: Rule[] }[];
  bindings: { principal: string; roles: string[] }[];
};
export type Facts = {
  principal: string;
  scope: string;
  hour: number;
  targetNamespace?: string;
  key?: string;
  ip?: string;
  country?: string;
  device?: string;
};
export function permissions(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    show: (input: { organization?: boolean } = {}) =>
      client.adminService<{ version: number; policy: Policy }>(
        namespace,
        "permissions",
        "show",
        input,
      ),
    simulate: (input: { policy: Policy; facts: Facts }) =>
      client.adminService<{ decision: "allow" | "deny" | "unchanged"; matched: string[] }>(
        namespace,
        "permissions",
        "simulate",
        input,
      ),
    save: (input: { organization?: boolean; version: number; policy: Policy }) =>
      client.adminService<{ version: number }>(namespace, "permissions", "save", input),
  };
}
