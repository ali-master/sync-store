import { OverloadService } from "@usex/nest-shield/services";
import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import { availableParallelism, loadavg } from "node:os";
import { getHeapStatistics } from "node:v8";
import * as z from "zod";
import { operation, type Context } from "./operation";

const max = z.coerce
  .number()
  .int()
  .min(1)
  .max(2048)
  .parse(process.env.SERVICE_CONCURRENCY ?? 128);
type State = {
  latencyMs?: number;
  guard: OverloadService;
  errors: number;
  until: number;
  rejected: number;
};
const states = new Map<string, State>();
function create(): State {
  return {
    guard: new OverloadService(
      {
        overload: {
          enabled: true,
          maxConcurrentRequests: max,
          maxQueueSize: Math.min(64, max),
          queueTimeout: 1000,
          shedStrategy: "fifo",
        },
      },
      { increment() {}, decrement() {}, gauge() {}, histogram() {}, summary() {} },
    ),
    errors: 0,
    until: 0,
    rejected: 0,
  };
}
// Sample process-wide load once per interval. Admission still runs for every request.
let nextSample = 0;
let currentCapacity = max;
function capacity() {
  const now = performance.now();
  if (now < nextSample) return currentCapacity;
  nextSample = now + 250;
  const mem = process.memoryUsage().heapUsed / getHeapStatistics().heap_size_limit;
  const cpu = loadavg()[0] / availableParallelism();
  currentCapacity = mem > 0.85 || cpu > 1.5 ? Math.max(1, Math.floor(max / 2)) : max;
  return currentCapacity;
}
export async function protect<T>(ctx: Context, name: string, run: () => Promise<T>) {
  const id = JSON.stringify([ctx.owner, name]);
  let state = states.get(id);
  if (!state) {
    if (states.size >= 2048) {
      const free = Array.from(states).find(
        ([, s]) =>
          !s.guard.getStatus().currentRequests &&
          !s.guard.getStatus().queueLength &&
          s.until < Date.now(),
      );
      if (!free) throw new ServiceUnavailableException();
      states.delete(free[0]);
    }
    state = create();
    states.set(id, state);
  }
  if (state.until > Date.now()) throw new ServiceUnavailableException("Circuit open");
  try {
    await state.guard.acquire(
      {
        request: {},
        response: {},
        handler: null,
        class: null,
        ip: "",
        userAgent: "",
        path: name,
        method: "POST",
        headers: {},
        timestamp: Date.now(),
      },
      { maxConcurrentRequests: capacity() },
    );
  } catch {
    state.rejected++;
    throw new ServiceUnavailableException("Over capacity");
  }
  const started = performance.now();
  try {
    const result = await run();
    const duration = performance.now() - started;
    state.latencyMs =
      state.latencyMs === undefined ? duration : state.latencyMs * 0.8 + duration * 0.2;
    state.errors = 0;
    state.until = 0;
    return result;
  } catch (e) {
    if (!(e instanceof HttpException && e.getStatus() < 500) && ++state.errors >= 5)
      state.until = Date.now() + 15000;
    throw e;
  } finally {
    state.guard.release();
  }
}
export const resilience = {
  status: operation(
    "admin:read",
    "Inspect this API replica's project bulkheads",
    z.strictObject({}),
    {},
    async (ctx) =>
      Array.from(states).flatMap(([key, s]) => {
        const [owner, name] = JSON.parse(key);
        return owner === ctx.owner
          ? [
              {
                name,
                ...s.guard.getStatus(),
                latencyMs: s.latencyMs,
                suggestedTimeoutMs: Math.ceil(
                  Math.min(30000, Math.max(500, (s.latencyMs ?? 2500) * 4)),
                ),
                errors: s.errors,
                rejected: s.rejected,
                open: s.until > Date.now(),
                capacity: capacity(),
              },
            ]
          : [];
      }),
  ),
  reset: operation(
    "admin:write",
    "Reset a local operation circuit",
    z.strictObject({ name: z.string().min(1).max(128) }),
    { name: "database.list" },
    async (ctx, v) => {
      const state = states.get(JSON.stringify([ctx.owner, v.name]));
      if (state) {
        state.errors = 0;
        state.until = 0;
      }
      return { reset: !!state };
    },
  ),
};
