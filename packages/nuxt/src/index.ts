import type { SyncStore, SyncStatus } from "@usex/sync-store-sdk";
export function bindClientStatus(
  client: SyncStore,
  useState: (name: string, init: () => Readonly<SyncStatus>) => { value: Readonly<SyncStatus> },
  onScopeDispose: (stop: () => void) => void,
  key: string,
) {
  const status = useState(key, () => client.getStatus());
  status.value = client.getStatus();
  onScopeDispose(
    client.on("status", (state) => {
      status.value = state;
    }),
  );
  return status;
}
