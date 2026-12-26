import type { SyncStore } from "@usex/sync-store";
export function externalStore(client: SyncStore) {
  return {
    subscribe: (notify: () => void) => client.on("status", notify),
    getSnapshot: () => client.getStatus(),
  };
}
