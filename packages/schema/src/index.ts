import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export function schemaRegistry(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const path = "/services/" + encodeURIComponent(options.namespace) + "/schema/";
  return {
    history: () => client.request("POST", path + "history", {}),
    validate: (value: unknown) => client.request("POST", path + "validate", { value }),
    publish: (schema: object, expectedVersion: number) =>
      client.request("POST", path + "publish", { schema, expectedVersion }),
  };
}
