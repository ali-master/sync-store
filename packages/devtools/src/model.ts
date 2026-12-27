import { z } from "zod";

const timestamp = z.number().int().min(0).max(8640000000000000);
const short = z.string().max(256);
const count = z.number().int().nonnegative();
const client = z.object({
  client: short.min(1),
  state: z.enum(["offline", "initializing", "syncing", "synced", "error", "closed"]),
  pending: count,
  connected: z.boolean(),
  acknowledgedAt: timestamp.nullable(),
});
export const eventKind = z.enum([
  "local",
  "remote",
  "conflict",
  "status",
  "connect",
  "disconnect",
  "reconnect",
  "reconnect-attempt",
  "online",
  "offline",
  "error",
  "quota-exceeded",
  "performance-warning",
  "queued",
  "request",
  "ack",
  "received",
  "failed",
]);
const event = client.extend({
  id: count.positive(),
  at: timestamp,
  kind: eventKind,
  key: short.optional(),
  before: short.optional(),
  after: short.optional(),
  operation: short.optional(),
  revision: short.optional(),
  write: short.optional(),
  protocol: z.enum(["http", "websocket"]).optional(),
  durationMs: z.number().nonnegative().optional(),
  statusCode: count.optional(),
  success: z.boolean().optional(),
  bytes: count.optional(),
  ttl: z.number().nonnegative().optional(),
  version: count.optional(),
  payload: z
    .object({
      before: z.string().max(32768),
      after: z.string().max(32768),
      metadata: z.string().max(32768).optional(),
    })
    .optional(),
});
export const traceSchema = z
  .object({
    initial: z.array(client).min(1).max(64),
    events: z.array(event).max(5000),
    notes: z
      .array(z.object({ id: count, text: z.string().max(512) }))
      .max(5000)
      .optional(),
  })
  .superRefine(({ initial, events, notes }, ctx) => {
    const names = new Set(initial.map((s) => s.client));
    const ids = new Set(events.map((e) => e.id));
    if (
      names.size !== initial.length ||
      events.some((e, i) => !names.has(e.client) || (i > 0 && events[i - 1].id >= e.id)) ||
      notes?.some((n) => !ids.has(n.id))
    )
      ctx.addIssue({ code: "custom", message: "Invalid session clients or event references" });
    for (const e of events)
      if (e.payload) {
        for (const text of Object.values(e.payload))
          if (text !== undefined) {
            try {
              JSON.parse(text);
            } catch {
              ctx.addIssue({ code: "custom", message: "Invalid captured JSON" });
              return;
            }
          }
      }
  });
export type ClientState = z.infer<typeof client>;
export type TraceEvent = z.infer<typeof event>;
export interface Trace {
  initial: readonly ClientState[];
  events: readonly TraceEvent[];
  notes?: readonly { id: number; text: string }[];
}
