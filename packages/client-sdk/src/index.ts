export { serviceClient, type ServiceOptions } from "./services";
export { connectSharedTabs, serveSharedTabs } from "./shared-tabs";
export { SyncStore } from "./remote-storage";
export type {
  SyncStoreConfig,
  ConnectivitySignal,
  BrowserSession,
  StorageItem,
  SyncEvent,
  StorageEventType,
  SyncDiagnostic,
  SyncStatus,
  ClientLogger,
  StoreSnapshot,
  ChangeEvent,
  ConflictData,
  ConnectionInfo,
  NetworkChangeEvent,
  PerformanceMetrics,
} from "./types";
