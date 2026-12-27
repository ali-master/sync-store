import { traceSchema, type Trace } from "./model";
export const maxFileSize = 16 * 1024 * 1024;
export function parseTrace(text: string): Trace {
  if (text.length > maxFileSize || new TextEncoder().encode(text).length > maxFileSize)
    throw new RangeError("Trace exceeds 16 MiB");
  const doc = JSON.parse(text);
  if (doc?.format !== "sync-store/1") throw new Error("Unsupported .synctrace version");
  return traceSchema.parse(doc.trace);
}

/** Keep timing and correlation, discard labels, user text, values and application-defined keys. */
export function redact(trace: Trace): Trace {
  const names = new Map(trace.initial.map((s, i) => [s.client, "client-" + (i + 1)]));
  const ids = new Map<string, string>();
  function alias(s: string | undefined, prefix: string) {
    if (s === undefined) return undefined;
    const key = prefix + s;
    if (!ids.has(key)) ids.set(key, prefix + (ids.size + 1));
    return ids.get(key);
  }
  const state = (s: Trace["initial"][number]) => ({
    client: names.get(s.client)!,
    pending: s.pending,
    connected: s.connected,
    acknowledgedAt: s.acknowledgedAt,
    state: s.state,
  });
  return {
    initial: trace.initial.map(state),
    events: trace.events.map((e) => ({
      ...state(e),
      at: e.at,
      id: e.id,
      kind: e.kind,
      key: alias(e.key, "key-"),
      revision: alias(e.revision, "revision-"),
      write: alias(e.write, "write-"),
      operation:
        e.operation &&
        [
          "setItem",
          "removeItem",
          "clear",
          "GET",
          "PUT",
          "DELETE",
          "POST",
          "sync:set",
          "sync:get",
          "sync:remove",
          "sync:clear",
          "sync:update",
          "sync:getAll",
          "sync:subscribe",
          "sync:unsubscribe",
        ].includes(e.operation)
          ? e.operation
          : undefined,
      bytes: e.bytes,
      protocol: e.protocol,
      durationMs: e.durationMs,
      statusCode: e.statusCode,
      success: e.success,
      ttl: e.ttl,
      version: e.version,
    })),
  };
}
export function serializeTrace(trace: Trace, { includePrivate = false } = {}) {
  const safe = traceSchema.parse(trace);
  const text = JSON.stringify({
    format: "sync-store/1",
    trace: includePrivate ? safe : redact(safe),
  });
  if (new TextEncoder().encode(text).length > maxFileSize)
    throw new RangeError("Trace exceeds 16 MiB. Shorten the capture.");
  return text;
}
export function annotate(trace: Trace, id: number, text: string): Trace {
  if (!trace.events.some((e) => e.id === id) || text.length > 512)
    throw new Error("Invalid bookmark");
  const notes = (trace.notes ?? []).filter((n) => n.id !== id);
  if (text.trim()) notes.push({ id, text: text.trim() });
  return { ...trace, notes };
}
export function compareSessions(a: Trace, b: Trace) {
  const counts = (t: Trace) => {
    const map = new Map<string, number>();
    for (const e of t.events) map.set(e.kind, (map.get(e.kind) ?? 0) + 1);
    return map;
  };
  const left = counts(a),
    right = counts(b);
  return [...new Set([...left.keys(), ...right.keys()])].map((kind) => ({
    kind,
    left: left.get(kind) ?? 0,
    right: right.get(kind) ?? 0,
    delta: (right.get(kind) ?? 0) - (left.get(kind) ?? 0),
  }));
}
