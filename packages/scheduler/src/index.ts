import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export function scheduler(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const path = "/services/" + encodeURIComponent(options.namespace) + "/scheduler/";
  return {
    save: (name: string, cron: string, zone = "UTC") =>
      client.request("POST", path + "save", { name, cron, zone }),
    list: () => client.request("POST", path + "list", {}),
    history: () => client.request("POST", path + "history", {}),
    remove: (name: string) => client.request("POST", path + "remove", { name }),
  };
}
