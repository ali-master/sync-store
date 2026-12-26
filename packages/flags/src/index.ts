import { serviceClient, type ServiceOptions } from "@usex/sync-store";

export function featureFlags(options: ServiceOptions) {
  const request = serviceClient(options, "flags");
  return {
    enabled: async (name: string, user?: string) =>
      (await request<{ enabled: boolean }>("evaluate", { name, user })).enabled,
    save: (name: string, enabled: boolean, percent: number, users: string[] = []) =>
      request("save", { name, enabled, percent, users }),
    list: () => request("list", {}),
    remove: (name: string) => request("remove", { name }),
  };
}
