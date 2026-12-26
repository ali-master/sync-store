import type { SyncStore } from "@usex/sync-store-sdk";
export function externalStore(client: SyncStore) {
  return {
    subscribe: (notify: () => void) => client.on("status", notify),
    getSnapshot: () => client.getStatus(),
  };
}
