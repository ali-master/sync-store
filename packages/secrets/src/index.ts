import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Rotation = { name: string; version: number; seconds: number };
export type Revision = { version: number; expires: string };
export function secretAdmin(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    history: (input: { name: string }) =>
      client.adminService<Revision[]>(namespace, "secrets", "history", input),
    accesses: (input: { name: string }) =>
      client.adminService<{ actor: string; version: number; at: string }[]>(
        namespace,
        "secrets",
        "accesses",
        input,
      ),
    rotate: (input: Rotation) =>
      client.adminService<Revision>(namespace, "secrets", "rotate", input),
  };
}

export function secrets(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(options.namespace))
    throw new Error("Invalid environment");
  const base = "/services/" + options.namespace + "/secrets/";
  return {
    put: (input: Rotation & { value: string }) =>
      client.request<Revision>("POST", base + "put", input),
    lease: (name: string) =>
      client.request<{ token: string; expires: string }>("POST", base + "lease", { name }),
    redeem: (name: string, token: string) =>
      client.request<{ version: number; value: string }>("POST", base + "redeem", { name, token }),
  };
}
