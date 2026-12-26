import { trace, SpanStatusCode, isSpanContextValid } from "@opentelemetry/api";
import { randomBytes } from "node:crypto";
import * as z from "zod";
import { operation, type Context } from "./operation";

const tracer = trace.getTracer("sync-store.services");
const spans = (ctx: Context) => ctx.database.native.collection("service_spans");
const sampling = z.coerce
  .number()
  .min(0)
  .max(1)
  .parse(process.env.SERVICE_TRACE_RATE ?? 0.01);
let inflight = 0;
export function observed<T>(ctx: Context, name: string, run: () => Promise<T>, rate = sampling) {
  return tracer.startActiveSpan("sync-store." + name, async (span) => {
    const start = performance.now(),
      at = new Date();
    let failed = false;
    try {
      span.setAttribute("sync.transport", ctx.via ?? "api");
      return await run();
    } catch (e) {
      failed = true;
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw e;
    } finally {
      const elapsed = performance.now() - start;
      const ids = span.spanContext();
      span.end();
      if (inflight < 64 && (failed || elapsed >= 500 || Math.random() < rate)) {
        const traceId = isSpanContextValid(ids) ? ids.traceId : randomBytes(16).toString("hex");
        const spanId = isSpanContextValid(ids) ? ids.spanId : randomBytes(8).toString("hex");
        inflight++;
        void spans(ctx)
          .insertOne({
            traceId,
            spanId,
            slow: elapsed >= 500,
            owner: ctx.owner,
            name,
            at,
            elapsed,
            failed,
            via: ctx.via,
          })
          .catch(() => undefined)
          .finally(() => {
            inflight--;
          });
      }
    }
  });
}
export const telemetry = {
  recent: operation(
    "admin:read",
    "Inspect sampled spans by minimum duration",
    z.strictObject({ ms: z.number().min(0) }),
    { ms: 0 },
    async (ctx, v) =>
      spans(ctx)
        .find(
          { owner: ctx.owner, elapsed: { $gte: v.ms } },
          { projection: { owner: 0, _id: 0 }, maxTimeMS: 1500 },
        )
        .sort({ at: -1 })
        .limit(100)
        .toArray(),
  ),
  trace: operation(
    "admin:read",
    "Order service spans for a trace",
    z.strictObject({ traceId: z.string().regex(/^[0-9a-f]{32}$/) }),
    { traceId: "0".repeat(32) },
    async (ctx, v) =>
      spans(ctx)
        .find({ owner: ctx.owner, traceId: v.traceId }, { projection: { owner: 0, _id: 0 } })
        .sort({ at: 1 })
        .limit(200)
        .toArray(),
  ),
};
