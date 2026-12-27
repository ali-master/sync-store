import {
  acquireBrowserSession,
  DelegatedSession,
  validateBrowserSession,
} from "./core/delegated-session";
import { assertJson } from "./utils/json";
import {
  createTransport,
  TransportMode,
  HttpTransport,
  type ITransport,
  type TransportResponse,
} from "./transport";
import type {
  SyncStoreConfig,
  BrowserSession,
  StorageItem,
  SyncEvent,
  ConflictData,
  BatchOperation,
  BatchResult,
  SyncFilter,
  ConnectionInfo,
  ChangeEvent,
  NetworkChangeEvent,
  ConnectivitySignal,
  RetryConfig,
  ClientLogger,
  SyncDiagnostic,
  SyncStatus,
  StoreSnapshot,
} from "./types";
import { ConnectionState, ConflictStrategy } from "./types";
import { EventEmitter } from "./core/event-emitter";
import { ConflictResolver } from "./core/conflict-resolver";
import { browserConnectivity } from "./core/network-manager";
import { Analytics } from "./core/analytics";
import { DataStorage } from "./utils/storage";
import { Logger } from "./utils/logger";
import { retryConfigs } from "./utils/retry";
import { generateInstanceId } from "./utils/base";

interface QueuedOperation {
  method: string;
  args: any[];
  timestamp: number;
  requestId?: string;
}

interface RemoteStorageEvents {
  diagnostic: SyncDiagnostic;
  status: Readonly<SyncStatus>;
  change: ChangeEvent;
  sync: SyncEvent;
  connect: Record<string, never>;
  disconnect: { reason: string };
  reconnect: { attempt: number };
  online: NetworkChangeEvent;
  offline: NetworkChangeEvent;
  "reconnect-attempt": { attempt: number; delay: number };
  error: { type: string; message: string; error: any };
  conflict: ConflictData;
  "network-change": NetworkChangeEvent;
  "quota-exceeded": { key: string; size: number; limit: number };
  "performance-warning": { metric: string; value: number; threshold: number };
}

export class SyncStore<
  Values extends Record<string, any> = Record<string, any>,
> extends EventEmitter<RemoteStorageEvents> {
  /** Connect using a user-bound session obtained from your authenticated application backend. */
  static async connect(options: {
    serverUrl: string;
    session: (signal?: AbortSignal) => Promise<BrowserSession>;
    connectivity?: ConnectivitySignal;
    autoRenew?: boolean;
    mode?: SyncStoreConfig["mode"];
    postQuantumPublicKey?: string;
  }): Promise<{ storage: SyncStore; expiresAt: number }> {
    const connectivity = options.connectivity ?? browserConnectivity;
    const session = await acquireBrowserSession(options.session, connectivity);
    validateBrowserSession(session);
    const endpoint = new URL(options.serverUrl);
    const storage = new SyncStore({
      serverUrl: options.serverUrl,
      apiKey: options.autoRenew === false ? session.token : undefined,
      connectivity: options.connectivity,
      userId: session.userId,
      branch: session.branch,
      mode: options.mode,
      postQuantumPublicKey: options.postQuantumPublicKey,
      namespace: JSON.stringify([
        endpoint.origin,
        endpoint.pathname.replace(/\/$/, ""),
        session.cacheScope,
      ]),
      autoConnect: false,
    });
    if (options.autoRenew !== false) {
      storage.delegatedSession = new DelegatedSession(
        session,
        options.session,
        () => {
          if (
            storage.transport.getType() === TransportMode.WEBSOCKET &&
            storage.transport.isConnected()
          ) {
            storage.transport.disconnect();
            if (storage.connectionInfo.state !== ConnectionState.DISCONNECTED)
              storage.handleDisconnect("Browser session renewed");
          }
        },
        (error, scopeChanged) => {
          if (scopeChanged) storage.disconnect();
          storage.handleConnectionError(error);
        },
      );
      storage.delegatedSession.start();
    }
    try {
      await storage.ready();
    } catch (error) {
      storage.destroy();
      throw error;
    }
    return {
      storage,
      get expiresAt() {
        return storage.delegatedSession?.expiresAt ?? session.expiresAt;
      },
    };
  }

  private delegatedSession?: DelegatedSession;
  private initialized = false;
  private closed = false;
  private status: Readonly<SyncStatus> = Object.freeze({
    state: "offline",
    ready: false,
    pendingCount: 0,
    lastAcknowledgedAt: null,
    error: null,
  });
  private historyTransport: HttpTransport;
  private transport: ITransport;
  private connecting?: Promise<void>;
  private flushing?: Promise<void>;
  private outbox: DataStorage;
  private readonly config: SyncStoreConfig & {
    serverUrl: string;
    instanceId: string;
    autoConnect: boolean;
    reconnection: boolean;
    timeout: number;
    retry: RetryConfig;
  };
  private localStorage: DataStorage;
  private syncQueue: QueuedOperation[] = [];
  // A null key represents a pending clear, which protects every key from remote updates.
  private readonly pendingCounts = new Map<string | null, number>();
  private readonly connectionInfo: ConnectionInfo;
  private conflictResolver: ConflictResolver;
  private readonly connectivity: ConnectivitySignal;
  private unsubscribeNetwork?: () => void;
  private online: boolean;
  private wantsConnection = false;
  private connectedBefore = false;
  private epoch = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private analytics: Analytics;
  private logger: ClientLogger;
  private subscriptions = new Set<string>();
  private readonly subscriptionUsers = new Map<string, number>();
  private syncFilter?: SyncFilter;
  private writesDuringSync?: Set<string | null>;
  private syncInProgress = new Map<string, Promise<any>>();
  private remoteVersions = new Map<
    string,
    { recordId: string; version: number; timestamp: number }
  >();

  constructor(config: SyncStoreConfig) {
    super();
    const removed = config as unknown as Record<string, any>;
    for (const field of ["debug", "network"]) {
      if (removed[field] !== undefined) throw new Error(`Unsupported SDK option: ${field}`);
    }
    for (const field of ["encryptionKey", "compressionEnabled", "cleanupStrategy", "maxItemSize"]) {
      if (removed.storage?.[field] !== undefined)
        throw new Error(`Unsupported SDK option: storage.${field}`);
    }
    if (removed.conflict?.mergeStrategy !== undefined)
      throw new Error("Unsupported SDK option: conflict.mergeStrategy");

    // Merge with defaults
    this.config = {
      serverUrl: config.serverUrl ?? "http://localhost:3000",
      instanceId: config.instanceId ?? generateInstanceId(),
      autoConnect: config.autoConnect ?? true,
      reconnection: config.reconnection ?? true,
      timeout: config.timeout ?? 5000,
      retry: retryConfigs.standard,
      conflict: {
        strategy: config.conflict?.strategy || ConflictStrategy.LAST_WRITE_WINS,
        autoResolve: config.conflict?.autoResolve ?? true,
        onConflict:
          config.conflict?.onConflict ||
          ((async () => {
            throw new Error("No conflict resolver provided");
          }) as (conflict: ConflictData) => Promise<any>),
      },
      analytics: {
        enabled: config.analytics?.enabled ?? false,
        endpoint: config.analytics?.endpoint,
        trackPerformance: config.analytics?.trackPerformance ?? true,
        trackErrors: config.analytics?.trackErrors ?? true,
        trackUsage: config.analytics?.trackUsage ?? true,
        customEvents: config.analytics?.customEvents ?? false,
        batchSize: config.analytics?.batchSize ?? 50,
        flushInterval: config.analytics?.flushInterval ?? 30000,
      },
      storage: {
        maxSize: config.storage?.maxSize ?? 10 * 1024 * 1024, // 10MB
        ttl: config.storage?.ttl,
      },
      ...config,
    };

    const cacheNamespace =
      !config.branch || config.branch === "main"
        ? (config.namespace ?? "sync")
        : `${config.namespace ?? "sync"}:branch:${config.branch}`;
    this.connectivity = config.connectivity ?? browserConnectivity;
    this.online = this.connectivity.isOnline();
    const transportConfig = {
      ...this.config,
      onDiagnostic: (event: SyncDiagnostic) => {
        if (this.hasListeners("diagnostic")) this.emitSync("diagnostic", event);
      },
      getCredential: () => {
        if (this.closed) throw new Error("Client is closed");
        return this.delegatedSession?.token() ?? this.config.apiKey;
      },
      renewCredential: (rejected: string) => this.delegatedSession?.renew(rejected),
    };
    this.transport = createTransport({
      ...transportConfig,
      reconnection: false, // The SDK owns one retry timer across socket, HTTP and auto modes.
      mode: (config.mode ??
        (config.postQuantumPublicKey !== undefined
          ? TransportMode.HTTP
          : TransportMode.AUTO)) as TransportMode,
    });
    this.historyTransport = new HttpTransport({ ...transportConfig, mode: TransportMode.HTTP });
    this.outbox = new DataStorage({
      namespace: `${cacheNamespace}:outbox:${config.userId}`,
      storage: config.storage?.adapter,
      maxSize: 10 * 1024 * 1024,
    });
    this.syncQueue = this.outbox.getItem<typeof this.syncQueue>("pending") ?? [];
    for (const operation of this.syncQueue) this.adjustPendingCount(operation, 1);
    this.updateStatus();

    // Initialize logger
    this.logger = config.logger ?? new Logger("SyncStore");
    this.logger.info("Initializing SyncStore", {
      userId: this.config.userId,
      instanceId: this.config.instanceId,
      serverUrl: this.config.serverUrl,
    });

    // Initialize connection info
    this.connectionInfo = {
      state: ConnectionState.DISCONNECTED,
      reconnectAttempts: 0,
    };

    // Initialize components
    this.localStorage = new DataStorage({
      namespace: `${cacheNamespace}:${this.config.userId}`,
      maxSize: this.config.storage?.maxSize ?? 10 * 1024 * 1024,
      storage: config.storage?.adapter,
      autoCleanup: true,
    });

    this.conflictResolver = new ConflictResolver(
      this.config.conflict?.strategy ?? ConflictStrategy.LAST_WRITE_WINS,
    );
    this.analytics = new Analytics(
      this.config.analytics ?? {
        enabled: false,
        trackPerformance: true,
        trackErrors: true,
        trackUsage: true,
      },
      this.config.userId,
      this.config.instanceId,
      this.connectivity,
    );

    // Set up event listeners
    this.setupEventListeners();
    this.transport.on("connect", () => this.handleConnect());
    this.transport.on("disconnect", ({ reason }) =>
      this.handleDisconnect(reason ?? "Disconnected"),
    );
    this.transport.on("error", (error) => this.handleConnectionError(error));
    this.transport.on("sync:update", (event) => {
      void this.handleRemoteUpdate(event).catch((error) => this.handleConnectionError(error));
    });
    this.transport.on("sync:remove", (event) => {
      void this.handleRemoteRemove(event);
    });
    this.transport.on("sync:conflict", (event) => {
      void this.handleConflict(event).catch((error) => this.handleConnectionError(error));
    });
    this.transport.on("pending-updates", (events) => {
      void this.handlePendingUpdates(events).catch((error) => this.handleConnectionError(error));
    });
    this.transport.on("reconnect", () => {
      if (!this.wantsConnection || !this.online) return;
      this.initialized = false;
      void this.ready().catch((error) => this.handleConnectionError(error));
    });

    try {
      if (config.initialSnapshot) {
        this.outbox.removeItem("checkpoint");
        this.hydrate(config.initialSnapshot);
      }
    } catch (error) {
      this.destroy();
      throw error;
    }

    // Auto-connect if enabled
    if (this.config.autoConnect) {
      this.wantsConnection = true;
      if (this.online) void this.connect().catch(() => {});
    }

    this.logger.info("SyncStore initialized successfully");
  }

  /**
   * Connect to the remote server
   */
  async connect(): Promise<void> {
    if (this.closed) throw new Error("Client is closed");
    this.wantsConnection = true;
    if (!this.online) throw new Error("Network is offline");
    if (this.connecting) return this.connecting;
    if (this.isConnected() && this.initialized) return;
    this.cancelReconnect();
    this.delegatedSession?.start();
    const epoch = this.epoch;
    const assertActive = () => {
      if (epoch !== this.epoch || !this.online || this.closed)
        throw new Error("Connection interrupted");
    };
    if (!this.isConnected())
      this.connectionInfo.state = this.connectionInfo.reconnectAttempts
        ? ConnectionState.RECONNECTING
        : ConnectionState.CONNECTING;
    this.updateStatus({ state: "initializing", ready: false, error: null });
    this.connecting = (async () => {
      await this.transport.connect();
      assertActive();
      await this.processSyncQueue();
      assertActive();
      await this.syncLocalStorageItems();
      assertActive();
      await this.transport.subscribe([
        ...new Set([...this.subscriptions, ...this.subscriptionUsers.keys()]),
      ]);
      assertActive();
      if (!this.isConnected()) throw new Error("Disconnected during initialization");
      this.initialized = true;
      this.updateStatus({
        state: this.syncQueue.length ? "syncing" : "synced",
        ready: true,
        error: null,
      });
      if (this.connectedBefore)
        void this.emit("reconnect", { attempt: this.connectionInfo.reconnectAttempts });
      this.connectedBefore = true;
      this.connectionInfo.reconnectAttempts = 0;
    })()
      .catch((error) => {
        if (epoch === this.epoch && this.online && !this.closed) {
          this.handleConnectionError(error);
          this.scheduleReconnect();
        }
        throw error;
      })
      .finally(() => {
        this.connecting = undefined;
        // An online edge can arrive while cancellation of the previous handshake is settling.
        if (epoch !== this.epoch && this.online && this.wantsConnection && !this.closed)
          this.scheduleReconnect(0);
      });
    return this.connecting;
  }

  /** Wait for queued work and the initial server snapshot, including after a failed initialization. */
  ready(): Promise<void> {
    return this.connect();
  }

  /** Read a stable snapshot suitable for a connection badge or React external store. */
  getStatus(): Readonly<SyncStatus> {
    return this.status;
  }

  /** Wait for server acknowledgement of queued writes; offline interruption rejects and preserves work. */
  async flush(): Promise<void> {
    if (this.closed) throw new Error("Client is closed");
    if (!this.isConnected()) throw new Error("Cannot flush while offline");
    await this.processSyncQueue();
    if (this.syncQueue.length)
      throw new Error("Disconnected before queued writes were acknowledged");
  }

  /** Optionally finish delivery before releasing resources; a failed flush leaves the client usable. */
  async close(options: { flush?: boolean } = {}): Promise<void> {
    if (this.closed) return;
    if (options.flush) await this.flush();
    this.destroy();
  }

  private updateStatus(patch: Partial<SyncStatus> = {}): void {
    if (this.closed && patch.state !== "closed") return;
    this.status = Object.freeze({ ...this.status, pendingCount: this.syncQueue.length, ...patch });
    void this.emit("status", this.status);
  }

  /**
   * Set an item with conflict resolution
   */
  async setItem<Key extends keyof Values & string>(
    key: Key,
    value: Values[Key],
    metadata?: Record<string, any>,
  ): Promise<void> {
    const startTime = performance.now();
    this.validateValue(key, value);
    if (metadata !== undefined) assertJson(metadata);
    value = JSON.parse(JSON.stringify(value));
    if (metadata !== undefined) metadata = JSON.parse(JSON.stringify(metadata));

    this.logger.debug(`Setting item: ${key}`);

    // Check if sync is already in progress for this key
    while (this.syncInProgress.has(key)) {
      await this.syncInProgress.get(key);
    }

    const syncPromise = this.performSetItem(key, value, metadata);
    this.syncInProgress.set(key, syncPromise);

    try {
      await syncPromise;
    } finally {
      this.syncInProgress.delete(key);
      const duration = performance.now() - startTime;
      this.analytics.trackSync("sync:set", duration, true, { key, hasMetadata: !!metadata });
    }
  }

  /**
   * Perform the actual set operation
   */
  private async performSetItem(
    key: string,
    value: any,
    metadata?: Record<string, any>,
  ): Promise<void> {
    if (this.closed) throw new Error("Client is closed");
    const timestamp = Date.now();
    const version = this.getNextVersion(key);

    // Store locally first - let DataStorage handle metadata wrapping
    const oldValue = this.localStorage.getItem(key);

    // Store just the value, with custom metadata that includes our sync info
    const customMetadata = {
      ...metadata,
      timestamp,
      version,
      syncMetadata: true,
    };

    this.queueSync("setItem", [key, value, metadata, version, timestamp]);
    this.localStorage.setItem(key, value, {
      metadata: customMetadata,
      ttl: metadata?.ttl ?? this.config.storage?.ttl,
    });

    // Emit local change event
    void this.emit("change", {
      operation: "setItem",
      key,
      oldValue,
      newValue: value,
      source: "local",
      timestamp,
      metadata,
    });

    if (this.isConnected()) await this.processSyncQueue();
  }

  /**
   * Get an item
   */
  getItem<Key extends keyof Values & string>(key: Key): Values[Key] | null {
    const startTime = performance.now();

    try {
      const result = this.localStorage.getItem<Values[Key]>(key);
      if (result === null) return null;

      this.analytics.trackStorageOperation("get", key, undefined, true);
      // DataStorage returns the actual value directly, no need to parse
      return result;
    } catch (error) {
      this.logger.error(`Failed to get item: ${key}`, { error });
      this.analytics.trackError("storage", error as Error, { operation: "get", key });
      return null;
    } finally {
      const duration = performance.now() - startTime;
      this.analytics.trackSync("sync:get", duration, true);
    }
  }

  /**
   * Remove an item
   */
  async removeItem(key: string): Promise<void> {
    const startTime = performance.now();

    this.logger.debug(`Removing item: ${key}`);

    const oldValue = this.getItem(key);
    this.queueSync("removeItem", [key]);
    this.localStorage.removeItem(key);

    // Emit local change event
    void this.emit("change", {
      operation: "removeItem",
      key,
      oldValue,
      newValue: null,
      source: "local",
      timestamp: Date.now(),
    });

    if (this.isConnected()) await this.processSyncQueue();

    const duration = performance.now() - startTime;
    this.analytics.trackSync("sync:remove", duration, true);
  }

  /**
   * Clear all items
   */
  async clear(): Promise<void> {
    const keys = this.getAllKeys();
    this.queueSync("clear", []);
    this.localStorage.clear();
    if (this.isConnected()) await this.processSyncQueue();

    // Emit change events for each cleared key
    keys.forEach((key) => {
      void this.emit("change", {
        operation: "clear",
        key,
        oldValue: null,
        newValue: null,
        source: "local",
        timestamp: Date.now(),
      });
    });

    this.analytics.track("storage_cleared", { keysCount: keys.length });
  }

  /**
   * Get all keys
   */
  getAllKeys(): string[] {
    return this.localStorage.getAllKeys().filter((key) => {
      try {
        return this.localStorage.hasItem(key);
      } catch {
        return false;
      }
    });
  }

  /**
   * Get all items
   */
  async getAllItems(): Promise<StorageItem[]> {
    if (this.isConnected()) {
      try {
        return await this.getRemoteItems();
      } catch (error) {
        this.logger.warn("Failed to get remote items, using local", { error });
      }
    }

    const keys = this.getAllKeys();
    return keys.map((key) => ({
      key,
      value: this.getItem(key),
      metadata: this.getItemMetadata(key),
    }));
  }

  /**
   * Get storage length
   */
  get length(): number {
    return this.getAllKeys().length;
  }

  /**
   * Check if item exists (locally or on server)
   */
  async hasItem(key: string): Promise<boolean> {
    // First check locally
    const localExists = this.localStorage.hasItem(key);
    if (localExists) return true;

    // If not found locally and connected, check server
    if (this.isConnected()) {
      try {
        const serverItem = await this.getRemoteItem(key);
        return serverItem !== null;
      } catch (error) {
        this.logger.warn(`Failed to check item existence on server: ${key}`, { error });
      }
    }

    return false;
  }

  /**
   * Get remaining TTL for item (fetch from server if needed)
   */
  async getTTL(key: string): Promise<number> {
    // First check locally
    const localTTL = this.localStorage.getTTL(key);
    if (localTTL >= 0) return localTTL;

    // If not found locally and connected, get from server
    if (this.isConnected()) {
      try {
        const serverItem = await this.getRemoteItem(key);
        if (serverItem && serverItem.metadata?.ttl) {
          const remaining = serverItem.timestamp + serverItem.metadata.ttl - Date.now();
          return Math.max(0, remaining);
        }
      } catch (error) {
        this.logger.warn(`Failed to get TTL from server: ${key}`, { error });
      }
    }

    return -1;
  }

  /**
   * Extend TTL for item and sync with server
   */
  async extendTTL(key: string, additionalMs: number): Promise<void> {
    // Check if item exists locally
    let item = this.localStorage.getItemWithMetadata<Values[string]>(key);

    // If not found locally but connected, try to get from server
    if (!item && this.isConnected()) {
      try {
        const serverItem = await this.getRemoteItem(key);
        if (serverItem) {
          // Store locally first
          await this.handleRemoteUpdate({
            type: "sync",
            key: serverItem.key,
            value: serverItem.value,
            metadata: serverItem.metadata,
            timestamp: serverItem.timestamp || Date.now(),
            version: serverItem.version,
            source: "remote",
          });
          item = this.localStorage.getItemWithMetadata<Values[string]>(key);
        }
      } catch (error) {
        this.logger.warn(`Failed to fetch item from server for TTL extension: ${key}`, { error });
      }
    }

    // Extend TTL locally
    if (item) {
      const newTTL = (item.metadata.ttl || 0) + additionalMs;
      await this.setItem(key, item.value, { ...item.metadata, ttl: newTTL });
    }
  }

  /**
   * Check if storage is near capacity (considers server storage limits)
   */
  async isNearCapacity(threshold = 80): Promise<boolean> {
    // Check local capacity
    const localNearCapacity = this.localStorage.isNearCapacity(threshold);

    // If connected, also check server capacity
    if (this.isConnected()) {
      try {
        const serverCapacity = await this.getServerStorageInfo();
        if (serverCapacity && serverCapacity.usagePercentage >= threshold) {
          return true;
        }
      } catch (error) {
        this.logger.warn("Failed to check server storage capacity", { error });
      }
    }

    return localNearCapacity;
  }

  /**
   * Export data for backup (includes server data)
   */
  async export(): Promise<Record<string, any>> {
    let exportData = this.localStorage.export();

    // If connected, merge with server data
    if (this.isConnected()) {
      try {
        const serverItems = await this.getRemoteItems();
        const serverData: Record<string, any> = {};

        serverItems.forEach((item) => {
          // Only include items not already in local export
          if (!exportData.data[item.key]) {
            serverData[item.key] = {
              value: item.value,
              metadata: {
                timestamp: item.timestamp || Date.now(),
                version: item.version,
                ...item.metadata,
              },
            };
          }
        });

        // Merge server data with local export
        exportData = {
          ...exportData,
          data: { ...exportData.data, ...serverData },
          includesServerData: true,
        };
      } catch (error) {
        this.logger.warn("Failed to include server data in export", { error });
        exportData.includesServerData = false;
      }
    }

    return exportData;
  }

  /**
   * Execute batch operations
   */
  async executeBatch(operations: BatchOperation[]): Promise<BatchResult> {
    const startTime = performance.now();
    const results: BatchResult["operations"] = [];

    for (const operation of operations) {
      try {
        let result: any = undefined;

        switch (operation.type) {
          case "set":
            await this.setItem(operation.key, operation.value, operation.metadata);
            break;
          case "remove":
            await this.removeItem(operation.key);
            break;
          case "get":
            result = this.getItem(operation.key);
            break;
        }

        results.push({
          operation,
          success: true,
          result,
        });
      } catch (error) {
        results.push({
          operation,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const totalTime = performance.now() - startTime;
    this.analytics.track("batch_operation", {
      operationsCount: operations.length,
      successCount: results.filter((r) => r.success).length,
      totalTime,
    });

    return {
      success: results.every((r) => r.success),
      operations: results,
      totalTime,
    };
  }

  /**
   * Subscribe to specific keys
   */
  async subscribe(keys: string[]): Promise<void> {
    keys.forEach((key) => this.subscriptions.add(key));

    if (this.isConnected()) await this.transport.subscribe(keys);

    this.analytics.track("subscribed", { keysCount: keys.length });
  }

  /**
   * Unsubscribe from keys
   */
  async unsubscribe(keys: string[]): Promise<void> {
    keys.forEach((key) => this.subscriptions.delete(key));
    await this.transport.unsubscribe(keys.filter((key) => !this.subscriptionUsers.has(key)));

    this.analytics.track("unsubscribed", { keysCount: keys.length });
  }

  /** Acquire an independent subscription for a component or document. Release it once on teardown. */
  retainSubscription(key: string, onError: (error: Error) => void): () => void {
    if (this.closed) throw new Error("Client is closed");
    const count = this.subscriptionUsers.get(key) ?? 0;
    this.subscriptionUsers.set(key, count + 1);
    if (!count && !this.subscriptions.has(key) && this.isConnected())
      void this.transport.subscribe([key]).catch(onError);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const remaining = this.subscriptionUsers.get(key)! - 1;
      if (remaining) this.subscriptionUsers.set(key, remaining);
      else {
        this.subscriptionUsers.delete(key);
        if (!this.closed && !this.subscriptions.has(key))
          void this.transport.unsubscribe([key]).catch(onError);
      }
    };
  }

  /**
   * Set sync filter
   */
  setSyncFilter(filter: SyncFilter): void {
    this.syncFilter = filter;
    this.outbox.removeItem("checkpoint");
    this.analytics.track("sync_filter_set", filter);
  }

  /** On-demand local inspection. No credentials, cached values or network requests. */
  inspectSync() {
    return {
      cacheSize: this.localStorage.getStats().totalSize,
      listeners: this.eventNames().reduce((n, name) => n + this.listenerCount(name), 0),
      subscriptions: [...new Set([...this.subscriptions, ...this.subscriptionUsers.keys()])].map(
        (key) => ({
          key,
          direct: this.subscriptions.has(key),
          leases: this.subscriptionUsers.get(key) ?? 0,
        }),
      ),
      outbox: this.syncQueue.map(({ method, args, timestamp }) => ({
        method,
        key: method === "clear" ? undefined : String(args[0]),
        timestamp,
      })),
    };
  }

  /**
   * Get connection info
   */
  getConnectionInfo(): ConnectionInfo {
    return {
      ...this.connectionInfo,
      isOnline: this.online,
    };
  }

  /**
   * Get analytics metrics
   */
  getAnalytics() {
    return this.analytics.getPerformanceMetrics();
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.online && this.transport.isConnected();
  }

  /**
   * Wait for connection
   */
  async waitForConnection(timeout?: number): Promise<void> {
    if (this.isConnected()) return;

    return new Promise((resolve, reject) => {
      timeout ??= this.config.timeout;
      const timeoutId = timeout
        ? setTimeout(() => {
            cleanup();
            reject(new Error("Connection timeout"));
          }, timeout)
        : undefined;

      const cleanup = () => {
        if (timeoutId) clearTimeout(timeoutId);
        this.off("connect", onConnect);
        this.off("error", onError);
      };

      const onConnect = () => {
        cleanup();
        resolve();
      };

      const onError = (error: any) => {
        cleanup();
        reject(error.error || new Error(error.message));
      };

      this.on("connect", onConnect);
      this.on("error", onError);
    });
  }

  /**
   * Disconnect from server
   */
  disconnect(): void {
    this.wantsConnection = false;
    this.suspendConnection();
  }

  private suspendConnection(): void {
    this.delegatedSession?.stop();
    this.epoch++;
    this.cancelReconnect();
    this.initialized = false;
    this.updateStatus({ state: "offline", ready: false });
    this.transport.disconnect();
    this.historyTransport.disconnect();
    this.handleDisconnect(this.online ? "Client disconnect" : "Network offline");
  }

  /**
   * Force sync all pending operations
   */
  async forceSync(): Promise<void> {
    if (!this.isConnected()) {
      throw new Error("Not connected to server");
    }

    await this.flush();
    this.analytics.track("force_sync", { queueSize: this.syncQueue.length });
  }

  /** Fetch retained versions over HTTP even when live synchronization uses WebSocket. */
  async getHistory(key: string, before?: string) {
    return this.unwrap(await this.historyTransport.getHistory(key, before));
  }

  /** List branch heads in this tenant, project and user namespace. */
  async getBranches() {
    return this.unwrap(await this.historyTransport.versioning("branches"));
  }
  /** Fork a committed snapshot; branch names cannot overwrite an existing branch. */
  async createBranch(name: string, commitId: string) {
    return this.unwrap(await this.historyTransport.versioning("branches", { name, commitId }));
  }
  async getCommits(before?: string) {
    return this.unwrap(
      await this.historyTransport.versioning(
        "commits" + (before ? "?before=" + encodeURIComponent(before) : ""),
      ),
    );
  }
  async getCommit(id: string) {
    return this.unwrap(await this.historyTransport.versioning("commits/" + encodeURIComponent(id)));
  }
  async getCommitTimeline() {
    return this.unwrap(await this.historyTransport.versioning("timeline"));
  }
  /** expectedHead prevents silently checkpointing a concurrently changed tree. */
  async commit(message: string, expectedHead: string | null, requestId: string) {
    return this.unwrap(
      await this.historyTransport.versioning("commits", { message, expectedHead }, requestId),
    );
  }
  /** Online whole-tree restore; retain requestId for retries after an uncertain response. */
  async restoreCommit(id: string, message: string, expectedHead: string | null, requestId: string) {
    return this.unwrap(
      await this.historyTransport.versioning(
        "commits/" + encodeURIComponent(id) + "/restore",
        { message, expectedHead },
        requestId,
      ),
    );
  }

  /** Preview the target version and current revision; restore requires both read and write access. */
  async previewRestore(key: string, revision: string) {
    return this.unwrap(await this.historyTransport.previewRestore(key, revision));
  }

  /** Restore online only, with an explicit request ID reusable after a lost acknowledgement. */
  async restoreVersion(
    key: string,
    revision: string,
    expected: { id: string; version: number } | null,
    requestId: string,
  ) {
    const result = this.unwrap(
      await this.historyTransport.restoreVersion(key, revision, expected, requestId),
    );
    if (this.isConnected()) await this.syncLocalStorageItems();
    return result;
  }

  /** Capture cache values for a scoped first render; never include credentials or pending writes. */
  dehydrate(): StoreSnapshot {
    return {
      format: 1,
      scope: this.snapshotScope(),
      capturedAt: Date.now(),
      items: this.getAllKeys()
        .filter((key) => !this.hasPendingKey(key))
        .map((key) => ({ key, value: this.getItem(key) })),
    };
  }

  /** Seed an empty cache before connecting. Existing local or pending work always wins. */
  private hydrate(snapshot: StoreSnapshot): void {
    if (
      snapshot.format !== 1 ||
      snapshot.scope !== this.snapshotScope() ||
      !Number.isFinite(snapshot.capturedAt) ||
      !Array.isArray(snapshot.items)
    )
      throw new Error("Snapshot scope does not match this client");
    for (const item of snapshot.items) {
      if (typeof item.key !== "string" || !item.key) throw new Error("Invalid snapshot key");
      this.validateValue(item.key, item.value);
    }
    for (const { key, value } of snapshot.items) {
      if (!this.hasPendingKey(key) && !this.localStorage.hasItem(key))
        this.localStorage.setItem(key, value);
    }
  }

  /** Match bootstrap state to the same endpoint, explicit cache scope, identity and branch. */
  private snapshotScope(): string {
    const url = new URL(this.config.serverUrl);
    return JSON.stringify([
      url.origin,
      url.pathname.replace(/\/$/, ""),
      this.config.namespace ?? "sync",
      this.config.userId,
      this.config.branch ?? "main",
    ]);
  }

  private validateValue(key: string, value: unknown): void {
    assertJson(value);
    if (this.config.schema) {
      if (!Object.prototype.hasOwnProperty.call(this.config.schema, key))
        throw new Error(`Unknown schema key: ${key}`);
      this.config.schema[key](value);
    }
  }

  // Private methods

  private setupEventListeners(): void {
    this.unsubscribeNetwork = this.connectivity.subscribe((online) => {
      if (this.closed || online === this.online) return;
      this.online = online;
      if (!online) {
        this.suspendConnection();
        this.connectionInfo.reconnectAttempts = 0;
      }
      const event = { state: this.connectionInfo.state, isOnline: online, timestamp: Date.now() };
      void this.emit("network-change", event);
      void this.emit(online ? "online" : "offline", event);
      if (online && this.wantsConnection && this.config.reconnection) this.scheduleReconnect(0);
    });

    this.analytics.on("performance-warning", (warning) => {
      void this.emit("performance-warning", warning);
    });
  }

  private handleConnect(): void {
    this.connectionInfo.state = ConnectionState.CONNECTED;
    this.connectionInfo.connectedAt = Date.now();
    delete this.connectionInfo.error;
    void this.emit("connect", {});
    this.analytics.track("connected");
  }

  private cancelReconnect(): void {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
  }

  private scheduleReconnect(immediateDelay?: number): void {
    if (
      !this.config.reconnection ||
      !this.wantsConnection ||
      !this.online ||
      this.closed ||
      this.reconnectTimer
    )
      return;
    const { maxAttempts, baseDelay, maxDelay, backoffStrategy, jitter } = this.config.retry;
    const attempt = this.connectionInfo.reconnectAttempts + 1;
    if (attempt > maxAttempts) return;
    const scale = backoffStrategy === "linear" ? attempt : 2 ** (attempt - 1);
    const delay =
      immediateDelay ??
      Math.round(Math.min(maxDelay, baseDelay * scale) * (jitter ? 0.5 + Math.random() / 2 : 1));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.online || !this.wantsConnection || this.closed) return;
      if (this.connecting) return;
      this.connectionInfo.reconnectAttempts = attempt;
      void this.emit("reconnect-attempt", { attempt, delay });
      void this.connect().catch(() => {});
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private handleDisconnect(reason: string): void {
    const previous = this.connectionInfo.state;
    this.connectionInfo.state = ConnectionState.DISCONNECTED;
    this.initialized = false;
    this.updateStatus({ state: "offline", ready: false, error: null });
    this.scheduleReconnect();
    if (previous !== ConnectionState.CONNECTED) return;
    this.logger.debug(`Transport disconnected: ${reason}`);
    void this.emit("disconnect", { reason });
    this.analytics.track("disconnected", { reason });
  }

  private handleConnectionError(error: any): void {
    if (!this.online || this.closed) return;
    this.connectionInfo.error = error.message || String(error);
    if (!this.isConnected()) this.connectionInfo.state = ConnectionState.ERROR;
    this.updateStatus({ state: "error", error: this.connectionInfo.error });

    void this.emit("error", {
      type: "connection",
      message: "Connection failed",
      error,
    });

    this.analytics.trackError("connection", error);
  }

  private async handleRemoteUpdate(data: SyncEvent): Promise<void> {
    if (!data.key || data.value === undefined || this.hasPendingKey(data.key)) return;

    // Check if this should be filtered
    if (this.syncFilter && !this.shouldSyncKey(data.key)) {
      return;
    }
    if (this.obsoleteEvent(data)) return;

    this.validateValue(data.key, data.value);
    const currentValue = this.getItem(data.key);

    // Apply remote update - let DataStorage handle metadata wrapping
    const customMetadata = {
      ...data.metadata,
      timestamp: data.timestamp,
      version: data.version || 1,
      syncMetadata: true,
    };

    this.localStorage.setItem(data.key, data.value, { metadata: customMetadata });
    this.recordEventVersion(data);

    if (this.hasListeners("diagnostic"))
      this.emitSync("diagnostic", {
        phase: "received",
        operation: data.type,
        key: data.key,
        revision:
          data.recordId && data.version !== undefined
            ? data.recordId + ":" + data.version
            : undefined,
      });
    void this.emit("sync", data);
    void this.emit("change", {
      operation: "setItem",
      key: data.key,
      oldValue: currentValue,
      newValue: data.value,
      source: "remote",
      timestamp: data.timestamp,
      metadata: data.metadata,
    });
  }

  private async handleRemoteRemove(data: SyncEvent): Promise<void> {
    if (!data.key || this.hasPendingKey(data.key)) return;
    if (this.obsoleteEvent(data)) return;

    const oldValue = this.getItem(data.key);
    this.localStorage.removeItem(data.key);
    if (!data.recordId) this.remoteVersions.delete(data.key);
    this.recordEventVersion(data);

    if (this.hasListeners("diagnostic"))
      this.emitSync("diagnostic", {
        phase: "received",
        operation: data.type,
        key: data.key,
        revision:
          data.recordId && data.version !== undefined
            ? data.recordId + ":" + data.version
            : undefined,
      });
    void this.emit("sync", data);
    void this.emit("change", {
      operation: "removeItem",
      key: data.key,
      oldValue,
      newValue: null,
      source: "remote",
      timestamp: data.timestamp,
    });
  }

  /** At-least-once outbox retries must not roll back a newer value or resurrect a deletion. */
  private obsoleteEvent(data: SyncEvent): boolean {
    if (!data.key || !data.recordId || data.version === undefined) return false;
    const previous = this.remoteVersions.get(data.key);
    if (
      previous &&
      (previous.recordId === data.recordId
        ? previous.version >= data.version
        : previous.timestamp > data.timestamp)
    )
      return true;
    return false;
  }

  private recordEventVersion(data: SyncEvent) {
    if (!data.key || !data.recordId || data.version === undefined) return;
    this.remoteVersions.set(data.key, {
      recordId: data.recordId,
      version: data.version,
      timestamp: data.timestamp,
    });
  }

  private async handleConflict(conflictData: ConflictData): Promise<void> {
    this.analytics.track("conflict_detected", {
      key: conflictData.key,
      conflictType: conflictData.conflictType,
    });

    if (this.config.conflict?.autoResolve ?? true) {
      const resolution = await this.conflictResolver.resolve(
        conflictData,
        this.config.conflict?.strategy ?? ConflictStrategy.LAST_WRITE_WINS,
        this.config.conflict?.onConflict,
      );

      if (resolution.success && resolution.resolvedValue !== undefined) {
        await this.setItem(conflictData.key, resolution.resolvedValue);
        this.analytics.track("conflict_resolved", {
          strategy: resolution.strategy,
          confidence: resolution.confidence,
        });
      }
    } else {
      void this.emit("conflict", conflictData);
    }
  }

  private async handlePendingUpdates(updates: SyncEvent[]): Promise<void> {
    for (const update of updates) {
      if (update.type === "sync") {
        await this.handleRemoteUpdate(update);
      } else if (update.type === "remove") {
        await this.handleRemoteRemove(update);
      }
    }

    this.analytics.track("pending_updates_processed", { count: updates.length });
  }

  /** Keep failed operations in order; only acknowledged writes leave the durable outbox. */
  private async processSyncQueue(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.updateStatus({ state: "syncing", error: null });
    this.flushing = (async () => {
      while (this.syncQueue.length && this.isConnected()) {
        const operation = this.syncQueue[0];
        if (!operation.requestId) {
          operation.requestId = crypto.randomUUID();
          this.outbox.setItem("pending", this.syncQueue);
        }
        const [key, value, metadata, version, timestamp] = operation.args;
        const startedAt = performance.now();
        const response =
          operation.method === "clear"
            ? await this.transport.clear(operation.requestId)
            : operation.method === "removeItem"
              ? await this.transport.removeItem(key, operation.requestId)
              : await this.transport.setItem(
                  key,
                  value,
                  metadata,
                  version,
                  timestamp,
                  operation.requestId,
                );
        const result = this.unwrap(response) as { id?: string; version?: number } | undefined;
        const remaining = this.syncQueue.slice(1);
        this.outbox.setItem("pending", remaining);
        this.syncQueue = remaining;
        this.adjustPendingCount(operation, -1);
        this.updateStatus({ lastAcknowledgedAt: Date.now() });
        if (this.hasListeners("diagnostic"))
          this.emitSync("diagnostic", {
            phase: "ack",
            operation: operation.method,
            key,
            requestId: operation.requestId,
            durationMs: performance.now() - startedAt,
            revision:
              result?.id && result.version !== undefined
                ? result.id + ":" + result.version
                : undefined,
          });
      }
    })()
      .catch((error) => {
        const operation = this.syncQueue[0];
        if (operation && this.hasListeners("diagnostic"))
          this.emitSync("diagnostic", {
            phase: "failed",
            operation: operation.method,
            key: operation.args[0],
            requestId: operation.requestId,
          });
        if ((this.online && this.wantsConnection) || this.isConnected())
          this.updateStatus({ state: "error", error: error.message });
        else this.updateStatus({ state: "offline", ready: false, error: null });
        throw error;
      })
      .finally(() => {
        this.flushing = undefined;
        if (!this.status.error)
          this.updateStatus({
            state: !this.isConnected()
              ? "offline"
              : !this.initialized
                ? "initializing"
                : this.syncQueue.length
                  ? "syncing"
                  : "synced",
          });
      });
    return this.flushing;
  }

  /** Refresh cached server data without uploading stale cache entries or resurrecting deletions. */
  private async syncLocalStorageItems(): Promise<void> {
    const epoch = this.epoch;
    const fingerprint = JSON.stringify([this.config.serverUrl, this.syncFilter ?? null]);
    const assertActive = () => {
      if (epoch !== this.epoch || this.closed || !this.online)
        throw new Error("Disconnected during reconciliation");
    };
    const saved = this.outbox.getItem<{ cursor: string; fingerprint: string }>("checkpoint");
    const writes = (this.writesDuringSync = new Set<string | null>());
    const locallyChanged = (key: string) =>
      writes.has(null) || writes.has(key) || this.hasPendingKey(key);
    try {
      if (saved?.fingerprint === fingerprint && this.transport.getChanges) {
        let cursor = saved.cursor;
        for (;;) {
          const response = await this.transport.getChanges(cursor);
          assertActive();
          if (!response.success && [404, 405].includes(response.metadata?.status)) break;
          const page = this.unwrap(response);
          if (page?.reset) break;
          if (
            !page ||
            typeof page.cursor !== "string" ||
            !Array.isArray(page.changes) ||
            (page.hasMore && page.cursor === cursor)
          )
            throw new Error("Invalid change page");
          for (const change of page.changes) {
            assertActive();
            if (!change.key || locallyChanged(change.key) || !this.shouldSyncKey(change.key))
              continue;
            if (change.type === "remove") await this.handleRemoteRemove(change);
            else await this.handleRemoteUpdate(change);
          }
          assertActive();
          cursor = page.cursor;
          this.outbox.setItem("checkpoint", { cursor, fingerprint });
          if (!page.hasMore) return;
        }
      }
      const versions = new Map(this.remoteVersions);
      const response = await this.transport.getAllItems(undefined, true);
      assertActive();
      const items = this.unwrap(response).filter((item) => this.shouldSyncKey(item.key));
      for (const item of items) {
        assertActive();
        if (locallyChanged(item.key)) continue;
        await this.handleRemoteUpdate({
          ...item,
          recordId: item.id,
          type: "sync",
          source: "remote",
          timestamp: item.timestamp ?? Date.now(),
        });
      }
      const keys = new Set(items.map((item) => item.key));
      for (const key of this.getAllKeys()) {
        assertActive();
        if (
          !keys.has(key) &&
          !locallyChanged(key) &&
          this.shouldSyncKey(key) &&
          this.remoteVersions.get(key) === versions.get(key)
        )
          await this.handleRemoteRemove({
            key,
            type: "remove",
            source: "remote",
            timestamp: Date.now(),
          });
      }
      assertActive();
      const cursor = response.metadata?.cursor;
      if (typeof cursor === "string") this.outbox.setItem("checkpoint", { cursor, fingerprint });
      else this.outbox.removeItem("checkpoint");
    } finally {
      if (this.writesDuringSync === writes) this.writesDuringSync = undefined;
    }
  }

  /** Persist pending changes before reporting them as queued; never silently truncate writes. */
  private queueSync(method: string, args: any[]): void {
    if (this.closed) throw new Error("Client is closed");
    const operation = { method, args, timestamp: Date.now(), requestId: crypto.randomUUID() };
    const queue = [...this.syncQueue, operation];
    this.outbox.setItem("pending", queue);
    this.syncQueue = queue;
    this.writesDuringSync?.add(method === "clear" ? null : args[0]);
    this.adjustPendingCount(operation, 1);
    this.updateStatus({ state: this.isConnected() ? "syncing" : "offline" });
    if (this.hasListeners("diagnostic"))
      this.emitSync("diagnostic", {
        phase: "queued",
        operation: method,
        key: args[0],
        requestId: operation.requestId,
      });
  }

  private adjustPendingCount(operation: QueuedOperation, change: 1 | -1): void {
    const key = operation.method === "clear" ? null : operation.args[0];
    const count = (this.pendingCounts.get(key) ?? 0) + change;
    if (count === 0) this.pendingCounts.delete(key);
    else this.pendingCounts.set(key, count);
  }

  /** Protect locally pending values from older remote events. */
  private hasPendingKey(key: string): boolean {
    return this.pendingCounts.has(null) || this.pendingCounts.has(key);
  }

  /** Surface transport failures instead of treating rejected requests as successful writes. */
  private unwrap<T>(response: TransportResponse<T>): T {
    if (!response.success) throw new Error(response.error ?? "Sync request failed");
    return response.data as T;
  }

  private async getRemoteItems(): Promise<StorageItem[]> {
    return this.unwrap(await this.transport.getAllItems()).filter((item) =>
      this.shouldSyncKey(item.key),
    );
  }

  private async getRemoteItem(key: string): Promise<StorageItem | null> {
    return this.unwrap(await this.transport.getItem(key));
  }

  private async getServerStorageInfo() {
    return this.unwrap(await this.transport.getStorageInfo());
  }

  private shouldSyncKey(key: string): boolean {
    if (!this.syncFilter) return true;

    // Check include patterns
    if (this.syncFilter.includePatterns) {
      const included = this.syncFilter.includePatterns.some((pattern) =>
        new RegExp(pattern).test(key),
      );
      if (!included) return false;
    }

    // Check exclude patterns
    if (this.syncFilter.excludePatterns) {
      const excluded = this.syncFilter.excludePatterns.some((pattern) =>
        new RegExp(pattern).test(key),
      );
      if (excluded) return false;
    }

    return true;
  }

  private getItemMetadata(key: string): Record<string, any> | undefined {
    try {
      const metadata = this.localStorage.getItemMetadata(key);
      if (!metadata || !metadata.syncMetadata) return undefined;

      // Return the custom metadata we stored, excluding internal sync fields
      const {
        timestamp: _timestamp,
        version: _version,
        syncMetadata: _syncMetadata,
        ...userMetadata
      } = metadata;
      return userMetadata;
    } catch {
      return undefined;
    }
  }

  private getNextVersion(key: string): number {
    return this.getCurrentVersion(key) + 1;
  }

  private getCurrentVersion(key: string): number {
    try {
      const metadata = this.localStorage.getItemMetadata(key);
      if (!metadata || !metadata.syncMetadata) return 0;

      return metadata.version || 0;
    } catch {
      return 0;
    }
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.updateStatus({ state: "closed", ready: false });
    this.disconnect();
    this.transport.destroy();
    this.historyTransport.destroy();
    this.outbox.destroy();
    this.unsubscribeNetwork?.();
    this.analytics.destroy();
    this.localStorage.destroy();
    this.removeAllListeners();

    this.logger.info("SyncStore destroyed");
  }
}
