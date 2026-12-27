import { z } from "zod";
import { traceSchema, type Trace, type TraceEvent } from "./model";
import { matchesBreakpoint, type Breakpoint } from "./breakpoints";

const nonnegativeInt = z.number().int().nonnegative();
export const faultsSchema = z
  .object({
    latencyMs: nonnegativeInt.max(600000),
    loss: z.number().min(0).max(1),
    duplicate: z.number().min(0).max(1),
    partition: z.array(z.string()),
    skewMs: z.record(z.string(), z.number().int()),
    quotaBytes: nonnegativeInt,
    crashAt: nonnegativeInt.positive(),
    reconnects: nonnegativeInt.max(100),
    offlineUntil: nonnegativeInt,
    reorder: z.boolean(),
    seed: nonnegativeInt,
    policy: z.enum(["first", "last", "merge"]),
  })
  .partial()
  .strict();

export type Faults = z.infer<typeof faultsSchema>;
export const scenarios: Record<string, Faults> = {
  "Clean network": {},
  "Subway Mode": { loss: 0.35, latencyMs: 450, duplicate: 0.2, seed: 9 },
  "Elevator Mode": { offlineUntil: 5, latencyMs: 1200 },
  "Airplane Mode": { offlineUntil: Number.MAX_SAFE_INTEGER },
  "Black Friday": { duplicate: 1, latencyMs: 800, reorder: true, reconnects: 10 },
  "Zombie Client": { crashAt: 2, offlineUntil: 7, reorder: true },
};
type Write = {
  id: number;
  client: string;
  key: string;
  value: unknown;
  at: number;
  bytes: number;
  remove: boolean;
};
type Delivery = Write & { due: number };
export function simulate(
  trace: Trace,
  faults: Faults = {},
  until = trace.events.length,
  breakpoint?: Breakpoint,
  after = 0,
) {
  faults = faultsSchema.parse(faults);
  let seed = faults.seed ?? 42;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  let queuedBytes = 0;
  const server = new Map<string, Write>(),
    queue = new Map<number, Write>(),
    flights: Delivery[] = [],
    seen = new Set<number>();
  const offline = new Set(trace.initial.filter((c) => !c.connected).map((c) => c.client));
  const log: { id: number; at: number; step: string; client: string; key?: string }[] = [];
  let clock = 0,
    stoppedAt: number | undefined,
    retries = 0;
  const record = (w: Pick<Write, "id" | "client"> & { key?: string }, step: string) =>
    log.push({ id: w.id, at: clock, step, client: w.client, key: w.key });
  function drain(time: number) {
    flights.sort((a, b) => b.due - a.due);
    while (flights.length && flights.at(-1)!.due <= time) {
      const w = flights.pop()!;
      clock = w.due;
      if (seen.has(w.id)) {
        record(w, "duplicate ignored");
        continue;
      }
      seen.add(w.id);
      queue.delete(w.id);
      queuedBytes -= w.bytes;
      const old = server.get(w.key);
      const wins = !old || (faults.policy !== "first" && w.at >= old.at);
      if (w.remove && wins) {
        server.delete(w.key);
        record(w, "removed");
      } else if (old && faults.policy === "merge" && isRecord(old.value) && isRecord(w.value)) {
        server.set(w.key, { ...w, value: { ...old.value, ...w.value } });
        record(w, "merged");
      } else if (wins) {
        server.set(w.key, w);
        record(w, "accepted");
      } else record(w, "kept previous");
    }
    if (Number.isFinite(time)) clock = time;
  }
  const dispatched = new Set<number>();
  function send(w: Write) {
    if (offline.has(w.client) || faults.partition?.includes(w.client) || dispatched.has(w.id))
      return;
    if (random() < (faults.loss ?? 0)) {
      record(w, "lost");
      retries++;
      return;
    }
    dispatched.add(w.id);
    const due =
      clock + (faults.latencyMs ?? 0) + (faults.reorder ? Math.floor(random() * 2000) : 0);
    flights.push({ ...w, due });
    if (random() < (faults.duplicate ?? 0)) flights.push({ ...w, due: due + 1 });
  }
  const events = trace.events.slice(0, until);
  for (const [i, e] of events.entries()) {
    drain(Math.max(clock, e.at - events[0].at));
    if (e.kind === "offline" || e.kind === "disconnect") offline.add(e.client);
    const reconnect = ["connect", "reconnect", "online"].includes(e.kind);
    if (reconnect) offline.delete(e.client);
    if (faults.crashAt === i + 1) {
      offline.add(e.client);
      record(e, "crash · durable queue retained");
      for (let j = flights.length - 1; j >= 0; j--)
        if (flights[j].client === e.client) {
          dispatched.delete(flights[j].id);
          flights.splice(j, 1);
        }
    }
    if (e.kind === "local" && e.key !== undefined) {
      const bytes = e.bytes ?? 0;
      if (queuedBytes + bytes > (faults.quotaBytes ?? Infinity)) record(e, "quota rejected");
      else {
        const write = {
          id: e.id,
          key: e.key,
          client: e.client,
          bytes,
          remove: e.operation === "removeItem" || e.operation === "clear",
          at:
            clock +
            (faults.skewMs && Object.hasOwn(faults.skewMs, e.client) ? faults.skewMs[e.client] : 0),
          value: e.payload ? JSON.parse(e.payload.after) : "event #" + e.id,
        };
        queue.set(e.id, write);
        queuedBytes += bytes;
        record(write, "queued");
      }
    }
    if (faults.crashAt && i + 1 === Math.max(faults.crashAt + 1, (faults.offlineUntil ?? 0) + 1))
      offline.delete(events[faults.crashAt - 1].client);
    if (e.kind === "reconnect-attempt") retries++;
    if (
      i >= (faults.offlineUntil ?? 0) &&
      (i === faults.crashAt || reconnect || e.kind === "local" || i === (faults.offlineUntil ?? 0))
    )
      for (const w of queue.values()) send(w);
    if (
      i >= after &&
      breakpoint &&
      matchesBreakpoint({ ...e, pending: queue.size }, breakpoint, retries)
    ) {
      stoppedAt = e.id;
      break;
    }
  }
  if (!stoppedAt && until >= trace.events.length) {
    if (events.length > (faults.offlineUntil ?? 0))
      for (let i = 0; i < Math.min(100, faults.reconnects ?? 0); i++) {
        drain(clock + 10);
        offline.clear();
        record(events.at(-1)!, "reconnect");
        for (const w of queue.values()) send(w);
      }
    drain(Infinity);
  }
  return {
    stoppedAt,
    log,
    pending: [...queue.values()],
    values: Object.fromEntries([...server].map(([k, w]) => [k, w.value])),
    retries,
    clock,
  };
}
function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
export function fork(trace: Trace, id: number, alternatives: TraceEvent[] = []): Trace {
  const index = trace.events.findIndex((e) => e.id === id);
  if (index < 0) throw new Error("Unknown branch point");
  return traceSchema.parse({
    initial: trace.initial,
    events: [...trace.events.slice(0, index + 1), ...alternatives],
    notes: trace.notes?.filter((note) => note.id <= id),
  });
}
