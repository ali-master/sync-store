export interface BrowserSession {
  token: string;
  expiresAt: number;
  userId: string;
  branch: string;
  cacheScope: string;
}

// Core types and interfaces for the client-sdk library

/** Supply platform connectivity from a browser, a native reachability API, or a test. */
export interface ConnectivitySignal {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export interface SyncStoreConfig {
  connectivity?: ConnectivitySignal;
  /** Optional per-key validators; throw to reject a value. Unknown keys are rejected when provided. */
  schema?: Record<string, (value: unknown) => void>;
  initialSnapshot?: StoreSnapshot;
  mode?: import("../transport/types").TransportMode | "http" | "websocket" | "auto";
  /**
   * Storage namespace
   *
   * @default "sync"
   */
  namespace?: string;
  serverUrl?: string;
  userId: string;
  instanceId?: string;
  apiKey?: string;
  /** Pinned base64 X-Wing public key. Enables encrypted HTTP requests and responses. */
  postQuantumPublicKey?: string;
  /** Fixed branch for this client. Create another client to switch branches. */
  branch?: string;
  autoConnect?: boolean;
  reconnection?: boolean;
  timeout?: number;
  retry?: RetryConfig;
  conflict?: ConflictConfig;
  analytics?: AnalyticsConfig;
  storage?: StorageConfig;
  /** Receive client lifecycle logs without enabling a separate analytics service. */
  logger?: ClientLogger;
}

export interface RetryConfig {
  maxAttempts: number;
  backoffStrategy: "linear" | "exponential";
  baseDelay: number;
  maxDelay: number;
  jitter?: boolean;
}

export interface ConflictConfig {
  strategy: ConflictStrategy;
  autoResolve: boolean;
  onConflict?: (conflict: ConflictData) => Promise<any>;
}

export interface AnalyticsConfig {
  enabled: boolean;
  endpoint?: string;
  trackPerformance?: boolean;
  trackErrors?: boolean;
  trackUsage?: boolean;
  customEvents?: boolean;
  batchSize?: number;
  flushInterval?: number;
}

export interface StorageConfig {
  maxSize?: number;
  ttl?: number;
  /** Supply isolated memory storage for tests or another Web Storage implementation. */
  adapter?: Storage;
}

export interface ClientLogger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export interface NetworkConfig {
  backgroundSync: boolean;
  backgroundInterval: number;
}

// Enums
export enum ConflictStrategy {
  LAST_WRITE_WINS = "last_write_wins",
  FIRST_WRITE_WINS = "first_write_wins",
  MERGE = "merge",
  MANUAL = "manual",
}

export enum MergeStrategy {
  DEEP_MERGE = "deep_merge",
  SHALLOW_MERGE = "shallow_merge",
  CUSTOM = "custom",
}

export enum ConnectionState {
  DISCONNECTED = "disconnected",
  CONNECTING = "connecting",
  CONNECTED = "connected",
  RECONNECTING = "reconnecting",
  DEGRADED = "degraded",
  ERROR = "error",
}

export enum ErrorType {
  NETWORK = "network",
  SERVER = "server",
  AUTHENTICATION = "authentication",
  QUOTA = "quota",
  CONFLICT = "conflict",
  VALIDATION = "validation",
  STORAGE = "storage",
}

export enum SyncMode {
  REALTIME = "realtime",
  BACKGROUND = "background",
  MANUAL = "manual",
  BATCH = "batch",
}

// Data structures
export interface StorageItem<T = any> {
  id?: string;
  key: string;
  value: T;
  metadata?: Record<string, any>;
  version?: number;
  timestamp?: number;
  size?: number;
  ttl?: number;
  tags?: string[];
}

export interface ConflictData<T = any> {
  id: string;
  key: string;
  localValue: T;
  remoteValue: T;
  localVersion: number;
  remoteVersion: number;
  localTimestamp: number;
  remoteTimestamp: number;
  conflictType: "version_mismatch" | "concurrent_update" | "schema_change";
  metadata?: Record<string, any>;
}

export interface SyncEvent<T = any> {
  eventId?: string;
  recordId?: string;
  type: "sync" | "remove" | "clear" | "conflict" | "batch" | "initial_sync";
  key?: string;
  value?: T;
  metadata?: Record<string, any>;
  timestamp: number;
  version?: number;
  source: "local" | "remote";
  instanceId?: string;
  // Properties for initial_sync type
  keys?: string[];
  uploadSucceeded?: number;
  uploadFailed?: number;
  downloadSucceeded?: number;
  downloadFailed?: number;
}

export interface BatchOperation {
  type: "set" | "remove" | "get";
  key: string;
  value?: any;
  metadata?: Record<string, any>;
}

export interface BatchResult {
  success: boolean;
  operations: Array<{
    operation: BatchOperation;
    success: boolean;
    error?: string;
    result?: any;
  }>;
  totalTime: number;
}

// Simplified network info - removed complex NetworkQuality interface

export interface PerformanceMetrics {
  syncLatency: number[];
  memoryUsage: number;
  operationTimes: Record<string, number>;
  isOnline: boolean;
  errorCount: Record<ErrorType, number>;
  cacheHitRate: number;
}

export interface AnalyticsEvent {
  type: string;
  data: Record<string, any>;
  timestamp: number;
  userId: string;
  instanceId: string;
  sessionId: string;
}

export interface SyncFilter {
  includePatterns?: string[];
  excludePatterns?: string[];
  maxItemSize?: number;
  syncOnlyRecent?: boolean;
  tags?: string[];
}

export interface ConnectionInfo {
  state: ConnectionState;
  connectedAt?: number;
  lastActivity?: number;
  isOnline?: boolean;
  reconnectAttempts: number;
  error?: string;
}

// Event types
export type StorageEventType =
  | "change"
  | "sync"
  | "connect"
  | "disconnect"
  | "reconnect"
  | "error"
  | "conflict"
  | "network-change"
  | "online"
  | "offline"
  | "reconnect-attempt"
  | "quota-exceeded"
  | "performance-warning";

export interface ChangeEvent<T = any> {
  operation?: "setItem" | "removeItem" | "clear";
  key: string;
  oldValue: T | null;
  newValue: T | null;
  source: "local" | "remote";
  timestamp: number;
  metadata?: Record<string, any>;
}

export interface NetworkChangeEvent {
  state: ConnectionState;
  isOnline: boolean;
  timestamp: number;
}

// Plugin system
export interface Plugin {
  name: string;
  version: string;
  install(storage: any): void;
  uninstall(storage: any): void;
}

export interface PluginHooks {
  beforeSync?: (data: any) => Promise<any>;
  afterSync?: (data: any) => Promise<void>;
  onConflict?: (conflict: ConflictData) => Promise<any>;
  onError?: (error: Error) => Promise<void>;
}

// Utility types
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type Awaitable<T> = T | Promise<T>;

export type EventListener<T = any> = (event: T) => void | Promise<void>;

export type UnsubscribeFn = () => void;

/** Delivery state concerns server acknowledgement, not whether another device has received it. */
export interface SyncDiagnostic {
  phase: "queued" | "ack" | "received" | "request" | "failed";
  operation: string;
  key?: string;
  requestId?: string;
  revision?: string;
  protocol?: "http" | "websocket";
  durationMs?: number;
  statusCode?: number;
  success?: boolean;
}

export interface SyncStatus {
  state: "offline" | "initializing" | "syncing" | "synced" | "error" | "closed";
  ready: boolean;
  pendingCount: number;
  lastAcknowledgedAt: number | null;
  error: string | null;
}

/** Cache bootstrap data is not proof of current connectivity or server acknowledgement. */
export interface StoreSnapshot {
  format: 1;
  scope: string;
  capturedAt: number;
  items: Array<{ key: string; value: unknown }>;
}
