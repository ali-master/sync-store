import { mountDevtools, type ClientState, type TraceEvent } from "@usex/sync-store-devtools";

/** A deterministic fixture. No session, credentials or application storage. */
export function showDemo(trigger: HTMLButtonElement) {
  const initial: ClientState[] = ["Writer", "Replica"].map((client) => ({
    client,
    state: "synced",
    pending: 0,
    connected: true,
    acknowledgedAt: null,
  }));
  const events: TraceEvent[] = [];
  const [writer, replica] = initial.map((s) => ({ ...s }));
  const start = Date.UTC(2026, 0, 1, 14, 32, 10);
  const revisions = new Map<string, number>();
  function add(client: ClientState, kind: TraceEvent["kind"], key?: string) {
    const id = events.length + 1;
    const at = start + id * 230;
    const change = kind === "local" || kind === "remote";
    if (kind === "local" && key) revisions.set(key, id);
    const sequence = key ? revisions.get(key) : undefined;
    const before = JSON.stringify({
      theme: "light",
      notifications: true,
      layout: { density: "cozy", columns: 2 },
      legacy: null,
    });
    const after = JSON.stringify({
      theme: "midnight",
      notifications: true,
      layout: { density: "compact", columns: 3 },
      revision: sequence,
    });
    events.push({
      ...client,
      id,
      at,
      kind,
      key,
      ...(change && {
        before: "object",
        after: "object",
        payload: { before, after, metadata: '{"ttl":60000}' },
        bytes: after.length,
        ttl: 60000,
      }),
      ...(sequence && { write: "write-" + sequence }),
      ...((kind === "ack" || kind === "remote") && { revision: "revision-" + sequence }),
      ...(kind === "ack" && {
        durationMs: id * 7,
        operation: "setItem",
        protocol: "websocket",
        success: true,
      }),
    });
  }
  function queue(key: string) {
    writer.pending++;
    if (writer.connected) writer.state = "syncing";
    add(writer, "local", key);
  }
  function deliver(key: string) {
    writer.pending--;
    if (!writer.pending) writer.state = "synced";
    writer.acknowledgedAt = start + events.length * 230;
    add(writer, "ack", key);
    add(replica, "remote", key);
  }
  for (const key of ["settings", "profile", "preferences"]) {
    queue(key);
    deliver(key);
  }
  writer.connected = false;
  writer.state = "offline";
  add(writer, "disconnect");
  const pending = ["draft", "settings", "profile", "preferences"];
  for (const key of pending) queue(key);
  add(writer, "reconnect-attempt");
  writer.connected = true;
  writer.state = "syncing";
  add(writer, "connect");
  add(writer, "conflict", "draft");
  for (const key of pending) deliver(key);
  add(writer, "reconnect");
  queue("preferences");
  deliver("preferences");

  return mountDevtools({ initial, events }, undefined, {
    dock: { trigger, defaultOpen: true, reserveSpace: true, label: "Demo" },
  });
}
