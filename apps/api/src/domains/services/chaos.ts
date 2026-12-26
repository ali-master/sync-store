import * as z from "zod";
import { operation } from "./operation";
const plan = z.strictObject({
  fault: z.enum(["redis", "socket", "replica", "network"]),
  outageMs: z.int().min(0).max(600000),
  latencyMs: z.int().min(0).max(10000),
  timeoutMs: z.int().min(1).max(30000),
  attempts: z.int().min(1).max(32),
});
export const chaos = {
  simulate: operation(
    "admin:write",
    "Run an isolated virtual-time outage and recovery drill",
    plan,
    { fault: "socket", outageMs: 2000, latencyMs: 50, timeoutMs: 1000, attempts: 6 },
    async (ctx, v) => {
      const attempts: {
        attempt: number;
        elapsed: number;
        delivered: boolean;
        lostAck: boolean;
        applied: number;
      }[] = [];
      let elapsed = 0,
        delivered = false;
      const applied = new Set<string>();
      for (let i = 0; i < v.attempts && !delivered; i++) {
        const down = elapsed < v.outageMs;
        const lostAck = down && v.fault === "network";
        const serviceTime = v.latencyMs + (down && v.fault === "redis" ? v.outageMs - elapsed : 0);
        if (!down || lostAck || (v.fault === "redis" && serviceTime <= v.timeoutMs))
          applied.add("test-command");
        delivered = (!down || v.fault === "redis") && serviceTime <= v.timeoutMs;
        elapsed +=
          down && v.fault === "socket"
            ? 0
            : (down && v.fault === "replica") || lostAck
              ? v.timeoutMs
              : Math.min(serviceTime, v.timeoutMs);
        attempts.push({ attempt: i + 1, elapsed, delivered, lostAck, applied: applied.size });
        if (!delivered && i < v.attempts - 1) elapsed += Math.min(30000, 250 * 2 ** i);
      }
      const result = {
        attempts,
        recovered: delivered,
        elapsed,
        verified: delivered && applied.size === 1,
        duplicateAttempts: attempts.filter((step) => step.lostAck).length,
      };
      await ctx.database.native
        .collection("chaos_runs")
        .insertOne({ owner: ctx.owner, actor: ctx.actor, at: new Date(), plan: v, ...result });
      return result;
    },
  ),
  history: operation(
    "admin:read",
    "Review the last 20 isolated simulations",
    z.strictObject({}),
    {},
    async (ctx) =>
      ctx.database.native
        .collection("chaos_runs")
        .find({ owner: ctx.owner }, { projection: { owner: 0, _id: 0 } })
        .sort({ at: -1 })
        .limit(20)
        .toArray(),
  ),
};
