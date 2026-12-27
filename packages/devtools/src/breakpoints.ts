import type { TraceEvent } from "./model";
export interface Breakpoint {
  key?: string;
  kind?: TraceEvent["kind"];
  pendingAbove?: number;
  bytesAbove?: number;
  retryAbove?: number;
}
export function matchesBreakpoint(e: TraceEvent, rule: Breakpoint, retries = 0) {
  return (
    (rule.key === undefined || rule.key === e.key) &&
    (rule.kind === undefined || e.kind === rule.kind) &&
    (rule.pendingAbove === undefined || e.pending > rule.pendingAbove) &&
    (rule.bytesAbove === undefined || (e.bytes ?? 0) > rule.bytesAbove) &&
    (rule.retryAbove === undefined || retries > rule.retryAbove)
  );
}
