import type { SyncStore, SyncStatus } from "@usex/sync-store-sdk";
export function statusStore(client: SyncStore) {
  return {
    subscribe(run: (state: Readonly<SyncStatus>) => void) {
      run(client.getStatus());
      return client.on("status", run);
    },
  };
}
