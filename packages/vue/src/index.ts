import type { SyncStore, SyncStatus } from "@usex/sync-store-sdk";
export function useSyncStatus(
  client: SyncStore,
  ref: { value: Readonly<SyncStatus> },
  onScopeDispose: (stop: () => void) => void,
) {
  ref.value = client.getStatus();
  onScopeDispose(
    client.on("status", (state) => {
      ref.value = state;
    }),
  );
  return ref;
}
