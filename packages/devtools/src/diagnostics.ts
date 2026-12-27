import type { Trace, TraceEvent } from "./model";
import { inspectJSON } from "./inspector";
export interface Budgets {
  pending?: number;
  durationMs?: number;
  bytes?: number;
  errors?: number;
}
export function lineage(trace: Trace, id: number) {
  const item = trace.events.find((e) => e.id === id);
  if (!item) return [];
  const related = new Set([item]);
  // A server revision can arrive before the writer observes its acknowledgement.
  for (let i = 0; i < 3; i++) {
    const writes = new Set([...related].map((e) => e.write).filter(Boolean));
    const revisions = new Set([...related].map((e) => e.revision).filter(Boolean));
    for (const e of trace.events)
      if ((e.write && writes.has(e.write)) || (e.revision && revisions.has(e.revision)))
        related.add(e);
  }
  return trace.events
    .filter((e) => related.has(e) || (item.key !== undefined && item.key === e.key))
    .map((e) => ({ ...e, evidence: related.has(e) ? "linked" : "same key" }));
}
export function diagnose(trace: Trace, budgets: Budgets = {}) {
  const findings: { id: number; cause: string; action: string }[] = [];
  const stats = new Map<string, { events: number; bytes: number; conflicts: number }>();
  const last = new Map(trace.initial.map((c) => [c.client, c]));
  const spans: TraceEvent[] = [];
  const pending = new Map<string, TraceEvent>();
  let errors = 0;
  for (const e of trace.events) {
    last.set(e.client, e);
    const flag = (cause: string, action: string) => findings.push({ id: e.id, cause, action });
    if (e.kind === "queued" && e.write) pending.set(e.write, e);
    if (e.kind === "ack" && e.write) pending.delete(e.write);
    if (e.key !== undefined) {
      const heat = stats.get(e.key) ?? { events: 0, bytes: 0, conflicts: 0 };
      heat.events++;
      heat.bytes += e.bytes ?? 0;
      if (e.kind === "conflict") heat.conflicts++;
      stats.set(e.key, heat);
    }
    if (e.durationMs !== undefined) spans.push(e);
    if (e.statusCode === 401 || e.statusCode === 403)
      flag("Access rejected", "Check session expiry and the scoped key permissions.");
    else if (e.statusCode === 429) flag("Rate limited", "Review quotas and retry backoff.");
    else if (e.kind === "conflict")
      flag("Concurrent versions", "Compare both edits and test another conflict policy.");
    else if (e.kind === "quota-exceeded")
      flag("Storage quota exceeded", "Inspect retained values and local capacity.");
    else if (e.kind === "performance-warning")
      flag("Performance warning", "Inspect nearby request spans.");
    else if (e.kind === "failed" || e.kind === "error" || e.success === false)
      flag("Operation failed", "Inspect the protocol and retry events around this point.");
    if (e.kind === "error" || e.kind === "failed" || e.success === false) errors++;
    if (e.pending > (budgets.pending ?? 10))
      flag("Queue budget exceeded", "Check connection and acknowledgement progress.");
    if ((e.bytes ?? 0) > (budgets.bytes ?? 102400))
      flag("Payload budget exceeded", "Inspect the largest JSON properties.");
    if ((e.durationMs ?? 0) > (budgets.durationMs ?? 1000))
      flag("Time budget exceeded", "Compare request and acknowledgement spans.");
    if (e.payload) {
      try {
        if (inspectJSON(e).some((f) => f.change === "type"))
          flag("Schema drift", "Inspect changed property types in JSON X-Ray.");
      } catch {
        flag("Large JSON structure", "Inspect a smaller sample.");
      }
    }
  }
  for (const s of last.values())
    if (s.pending)
      findings.push({
        id: trace.events.findLast((e) => e.client === s.client)?.id ?? 0,
        cause:
          s.client +
          (s.connected ? " · pending at capture end" : " · disconnected with pending writes"),
        action: "Reconnect and check whether the outbox drains.",
      });
  return {
    findings,
    spans,
    errors,
    pending: [...pending.values()],
    heat: [...stats].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.events - a.events),
    clients: [...last.values()],
    overBudget:
      errors > (budgets.errors ?? 0) || findings.some((f) => f.cause.includes("budget exceeded")),
  };
}
export function convergence(trace: Trace, key: string) {
  const states = new Map<string, string>();
  for (const e of trace.events) {
    if (e.key !== key) continue;
    if (e.kind === "local" || e.kind === "queued" || e.kind === "conflict") states.delete(e.client);
    if (e.kind === "ack" || e.kind === "received") {
      if (e.revision) states.set(e.client, e.revision);
      else states.delete(e.client);
    }
  }
  return {
    status:
      states.size < trace.initial.length || states.size < 2
        ? "unknown"
        : new Set(states.values()).size === 1
          ? "same observed revision"
          : "different observed revisions",
    revisions: Object.fromEntries(states),
  };
}

/** Parent write spans enclose the protocol requests observed for the same SDK write ID. */
export function flamegraph(trace: Trace) {
  const writes = new Map<string, TraceEvent[]>();
  for (const e of trace.events)
    if (e.write) {
      const spans = writes.get(e.write) ?? [];
      spans.push(e);
      writes.set(e.write, spans);
    }
  return [...writes].map(([write, rows]) => {
    const begin = rows[0],
      last = rows.at(-1)!;
    const duration = Math.max(1, last.at - begin.at, ...rows.map((e) => e.durationMs ?? 0));
    return {
      write,
      key: begin.key,
      first: begin.id,
      duration,
      complete: last.kind === "ack",
      children: rows
        .filter((e) => e.kind === "request")
        .map((e) => ({
          id: e.id,
          operation: e.operation,
          start: Math.max(0, e.at - begin.at - (e.durationMs ?? 0)),
          duration: e.durationMs ?? 0,
          success: e.success,
        })),
    };
  });
}
export function monitor(
  tools: import("./recorder").Devtools,
  budgets: Budgets,
  onAlert: (alert: ReturnType<typeof diagnose>["findings"][number]) => void,
) {
  let previous = 0;
  return tools.subscribe(() => {
    const trace = tools.snapshot(),
      last = trace.events.at(-1);
    if (!last || last.id <= previous) return;
    previous = last.id;
    const result = diagnose({ initial: [], events: [last] }, budgets);
    for (const finding of result.findings)
      if (!finding.cause.includes("pending at capture end")) onAlert(finding);
  });
}
