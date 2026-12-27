import { parseTrace, serializeTrace } from "./replay";
import type { Devtools, Trace } from "./recorder";

/** Opt in on both ends. Messages contain only redacted snapshots from this origin. */
export function publishTab(tools: Devtools, channel: string) {
  const bus = new BroadcastChannel(channel),
    id = crypto.randomUUID();
  let pending: ReturnType<typeof setTimeout> | undefined;
  function send() {
    if (!pending)
      pending = setTimeout(() => {
        pending = undefined;
        bus.postMessage({ id, session: serializeTrace(tools.snapshot()) });
      }, 100);
  }
  const unsubscribe = tools.subscribe(send);
  bus.onmessage = (e) => {
    if (e.data === "discover") send();
  };
  send();
  return () => {
    unsubscribe();
    clearTimeout(pending);
    bus.postMessage({ id, closed: true });
    bus.close();
  };
}
export function watchTabs(channel: string, onChange: (id: string, trace: Trace | null) => void) {
  const bus = new BroadcastChannel(channel);
  bus.onmessage = (e) => {
    const data = e.data;
    if (!data || typeof data.id !== "string" || data.id.length > 64) return;
    if (data.closed === true) return onChange(data.id, null);
    if (typeof data.session !== "string") return;
    let trace: Trace;
    try {
      trace = parseTrace(data.session);
    } catch {
      return;
    }
    onChange(data.id, trace);
  };
  bus.postMessage("discover");
  return () => bus.close();
}
export function exposeToExtension(tools: Devtools) {
  const target = window as Window & { __SYNC_STORE_TRACE__?: () => string };
  const read = () => serializeTrace(tools.snapshot());
  target.__SYNC_STORE_TRACE__ = read;
  return () => {
    if (target.__SYNC_STORE_TRACE__ === read) delete target.__SYNC_STORE_TRACE__;
  };
}
