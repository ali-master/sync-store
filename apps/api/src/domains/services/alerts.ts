import { Logger } from "@nestjs/common";
import * as z from "zod";
import type { Database } from "../../modules/db";
import { operation } from "./operation";
import { enqueueHooks } from "./webhooks";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";

const thresholds = z.strictObject({
  failures: z.number().int().positive(),
  denials: z.number().int().positive(),
  p95Ms: z.number().positive(),
  calls: z.number().int().positive(),
  deadLetters: z.number().int().positive().optional(),
  changedBytes: z.number().int().positive().optional(),
});
type Rule = z.infer<typeof thresholds> & { _id: string; tenant: string | null; project: string };
const rules = (db: Database) => db.native.collection<Rule>("alert_rules");
async function measure(db: Database, tenant: string | null, project: string, end: Date) {
  const [mcp, changes, deadLetters] = await Promise.all([
    db.native
      .collection("mcp_events")
      .aggregate(
        [
          {
            $match: {
              "meta.tenant": tenant,
              project,
              at: { $gte: new Date(+end - 300000), $lt: end },
              status: { $in: ["success", "failed", "denied"] },
            },
          },
          {
            $group: {
              _id: null,
              calls: { $sum: 1 },
              failures: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
              denials: { $sum: { $cond: [{ $eq: ["$status", "denied"] }, 1, 0] } },
              latency: { $percentile: { input: "$durationMs", p: [0.95], method: "approximate" } },
            },
          },
        ],
        { maxTimeMS: 5000 },
      )
      .toArray(),
    db.native
      .collection("storage_change_events")
      .aggregate(
        [
          {
            $match: {
              tenantId: tenant ?? "default",
              project,
              time: { $gte: new Date(+end - 300000), $lt: end },
            },
          },
          { $group: { _id: null, bytes: { $sum: "$bytes" } } },
        ],
        { maxTimeMS: 5000 },
      )
      .toArray(),
    db.native
      .collection("queue_jobs")
      .countDocuments(
        { owner: JSON.stringify([tenant, project]), terminal: true, availableAt: { $lte: end } },
        { maxTimeMS: 5000 },
      ),
  ]);
  const [row] = mcp;
  return {
    deadLetters,
    changedBytes: changes[0]?.bytes ?? 0,
    calls: row?.calls ?? 0,
    failures: row?.failures ?? 0,
    denials: row?.denials ?? 0,
    p95Ms: row?.latency[0] ?? 0,
  };
}
export async function evaluateAlerts(db: Database) {
  const end = new Date(Math.floor(Date.now() / 300000) * 300000);
  for await (const rule of rules(db).find()) {
    try {
      const sample = await measure(db, rule.tenant, rule.project, end);
      const exceeded = (Object.keys(sample) as (keyof typeof sample)[]).filter(
        (k) => sample[k] >= (rule[k] ?? Infinity),
      );
      if (!exceeded.length) continue;
      const id = JSON.stringify([rule._id, +end]);
      await inMutation(db, async () => {
        const session = mutationSession.getStore();
        const result = await db.native
          .collection<{ _id: string; owner: string; end: Date; expiresAt: Date }>("service_alerts")
          .updateOne(
            { _id: id },
            {
              $setOnInsert: {
                owner: rule._id,
                end,
                exceeded,
                sample,
                expiresAt: new Date(+end + 30 * 86400000),
              },
            },
            { upsert: true, session },
          );
        if (result.upsertedCount)
          await enqueueHooks(db.native, session, rule.tenant ?? "default", rule.project, {
            id,
            key: exceeded.join(","),
            action: "mcp.alert",
          });
      });
    } catch {
      Logger.error("Failed to evaluate a project alert window", "ServiceAlerts");
    }
  }
}
export const alerts = {
  status: operation(
    "admin:read",
    "Inspect five minutes of MCP activity and storage changes plus the dead-letter backlog.",
    z.strictObject({}),
    {},
    async (ctx) => ({
      thresholds: await rules(ctx.database).findOne({ _id: ctx.owner }),
      sample: await measure(ctx.database, ctx.tenant, ctx.project, new Date()),
    }),
  ),
  configure: operation(
    "admin:write",
    "Alert on MCP thresholds, bytes changed and exhausted queue messages.",
    thresholds,
    { calls: 1000, failures: 10, denials: 5, p95Ms: 500, deadLetters: 5, changedBytes: 10485760 },
    async (ctx, i) => {
      await rules(ctx.database).replaceOne(
        { _id: ctx.owner },
        { tenant: ctx.tenant, project: ctx.project, ...i },
        { upsert: true },
      );
      return { saved: true };
    },
  ),
  history: operation(
    "admin:read",
    "Read the 50 latest threshold breaches.",
    z.strictObject({}),
    {},
    async (ctx) =>
      ctx.database.native
        .collection("service_alerts")
        .find({ owner: ctx.owner })
        .sort({ end: -1 })
        .limit(50)
        .toArray(),
  ),
  disable: operation(
    "admin:write",
    "Stop future project alerts.",
    z.strictObject({}),
    {},
    async (ctx) => ({
      disabled: (await rules(ctx.database).deleteOne({ _id: ctx.owner })).deletedCount === 1,
    }),
  ),
};
