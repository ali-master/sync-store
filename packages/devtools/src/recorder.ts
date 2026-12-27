import type { SyncStore } from "@usex/sync-store-sdk";
import type { ClientState, Trace, TraceEvent } from "./model";
export type { ClientState, Trace, TraceEvent } from "./model";

type Client = Pick<SyncStore, "on" | "getStatus" | "getConnectionInfo"> & {
  inspectSync?: () => Omit<Resources, "client">;
};
const signals = [
  "connect",
  "disconnect",
  "reconnect",
  "reconnect-attempt",
  "online",
  "offline",
  "error",
  "quota-exceeded",
  "performance-warning",
  "status",
] as const;
export interface Resources {
  client: string;
  cacheSize: number;
  listeners: number;
  outbox: { key?: string; method: string; timestamp: number }[];
  subscriptions: { key: string; direct: boolean; leases: number }[];
}
export interface Devtools {
  snapshot(): Trace;
  resources(): Resources[];
  subscribe(listener: () => void): () => void;
  dispose(): void;
}
export interface CaptureOptions {
  limit?: number;
  showKeys?: boolean;
  captureValues?: boolean;
}

function shape(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return `array [${value.length}]`;
  return typeof value;
}
function aliases(limit: number, prefix: string) {
  const ids = new Map<string, string>();
  let next = 0;
  return (value: string) => {
    const id = ids.get(value) ?? prefix + ++next;
    ids.delete(value);
    if (ids.size >= limit) ids.delete(ids.keys().next().value!);
    ids.set(value, id);
    return id;
  };
}

/** Observes public events only. Resource inspection is on demand, never on a write path. */
export function createDevtools(
  clients: Record<string, Client>,
  { limit = 300, showKeys = false, captureValues = false }: CaptureOptions = {},
): Devtools {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000)
    throw new RangeError("Trace limit must be an integer between 1 and 5000");
  const sources = Object.entries(clients);
  if (
    !sources.length ||
    sources.length > 64 ||
    sources.some(([name]) => !name.trim() || name.length > 256)
  )
    throw new Error("Provide 1 to 64 named Sync Store clients");
  const events: TraceEvent[] = [];
  const initial = new Map<string, ClientState>();
  const keyId = aliases(limit, "key-");
  const label = (key: string) => (showKeys && key.length <= 256 ? key : keyId(key));
  const revision = aliases(limit, "revision-"),
    write = aliases(limit, "write-");
  const listeners = new Set<() => void>();
  const detach: (() => void)[] = [];
  let sequence = 0;
  for (const [client, store] of sources) {
    function read(): ClientState {
      const { state, pendingCount, lastAcknowledgedAt } = store.getStatus();
      return {
        client,
        state,
        pending: pendingCount,
        acknowledgedAt: lastAcknowledgedAt,
        connected: store.getConnectionInfo().state === "connected",
      };
    }
    initial.set(client, read());
    let change: { key?: string; operation: string; revision?: string; write?: string } | undefined;
    function record(
      kind: TraceEvent["kind"],
      detail?: Partial<Omit<TraceEvent, keyof ClientState | "kind" | "at" | "id">>,
    ) {
      events.push({ id: ++sequence, at: Date.now(), kind, ...read(), ...detail });
      if (events.length > limit) {
        const { client, state, pending, connected, acknowledgedAt } = events.shift()!;
        initial.set(client, { client, state, pending, connected, acknowledgedAt });
      }
      for (const listener of listeners)
        try {
          listener();
        } catch {
          console.error("Sync Store DevTools subscriber failed");
        }
    }
    detach.push(
      ...signals.map((signal) => store.on(signal, () => record(signal))),
      store.on("change", ({ source, key, oldValue, newValue, metadata, operation }) => {
        const after = JSON.stringify(newValue) ?? "null";
        const bytes = new TextEncoder().encode(after).length;
        const before = captureValues ? (JSON.stringify(oldValue) ?? "null") : "";
        const meta = captureValues && metadata ? JSON.stringify(metadata) : undefined;
        const payload =
          captureValues && bytes + new TextEncoder().encode(before + (meta ?? "")).length <= 32768
            ? { before, after, metadata: meta }
            : undefined;
        const related = change?.key === key ? change : undefined;
        change = undefined;
        record(source, {
          operation: operation ?? related?.operation,
          write: related?.write,
          revision: related?.revision,
          key: label(key),
          before: shape(oldValue),
          after: shape(newValue),
          bytes,
          ttl: typeof metadata?.ttl === "number" && metadata.ttl >= 0 ? metadata.ttl : undefined,
          version:
            Number.isSafeInteger(metadata?.version) && metadata!.version >= 0
              ? metadata!.version
              : undefined,
          payload,
        });
      }),
      store.on("conflict", ({ key }) => record("conflict", { key: label(key) })),
      store.on("diagnostic", (d) => {
        const refs = {
          key: d.key,
          operation: d.operation,
          write: d.requestId ? write(d.requestId) : undefined,
          revision: d.revision ? revision(d.revision) : undefined,
        };
        if (d.phase === "queued" || d.phase === "received") change = refs;
        record(d.phase, {
          operation: d.operation,
          protocol: d.protocol,
          statusCode: d.statusCode,
          durationMs: d.durationMs,
          success: d.success,
          key: d.key === undefined ? undefined : label(d.key),
          write: refs.write,
          revision: refs.revision,
        });
      }),
    );
  }
  return {
    snapshot: () => structuredClone({ initial: [...initial.values()], events }),
    resources: () =>
      sources.flatMap(([client, store]) => {
        const info = store.inspectSync?.();
        if (!info) return [];
        return [
          {
            ...info,
            client,
            subscriptions: info.subscriptions.map((s) => ({ ...s, key: label(s.key) })),
            outbox: info.outbox.map((item) => ({
              ...item,
              key: item.key === undefined ? undefined : label(item.key),
            })),
          },
        ];
      }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      for (const stop of detach.splice(0)) stop();
      listeners.clear();
      sources.length = 0;
    },
  };
}
