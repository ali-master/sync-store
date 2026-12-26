import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Target = { id: string; keyId: string };
export function governance(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    inventory: (input: { keyId: string; after: number }) =>
      client.adminService<{
        items: {
          id: string;
          seq: number;
          version: number;
          hold?: boolean;
          archived?: boolean;
          classification?: string;
          retention?: string;
        }[];
        next: number;
      }>(namespace, "governance", "inventory", input),
    inspect: (input: Target) =>
      client.adminService<{
        fields: { name: string; suspectedPersonal: boolean }[];
        version: number;
        hold: boolean;
        archived: boolean;
      }>(namespace, "governance", "inspect", input),
    classify: (
      input: Target & {
        version: number;
        classification: "personal" | "internal" | "restricted";
        days: number;
        hold: boolean;
      },
    ) =>
      client.adminService<{ version: number; retention: string }>(
        namespace,
        "governance",
        "classify",
        input,
      ),
    erase: (input: Target & { version: number }) =>
      client.adminService<{ erased: boolean }>(namespace, "governance", "erase", input),
  };
}
