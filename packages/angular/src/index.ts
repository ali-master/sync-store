import type { SyncStore, SyncStatus } from "@usex/sync-store-sdk";
export function bindStatus(
  client: SyncStore,
  signal: { set: (value: Readonly<SyncStatus>) => void },
  destroyRef: { onDestroy: (fn: () => void) => unknown },
) {
  signal.set(client.getStatus());
  const stop = client.on("status", (state) => signal.set(state));
  destroyRef.onDestroy(stop);
  return stop;
}
