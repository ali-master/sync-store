import { ConflictException, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
const cents = z.int().min(0).max(100000000);
const plan = z.strictObject({
  name: identifier,
  base: cents,
  perThousand: cents,
  included: z.int().nonnegative(),
  ceiling: cents,
});
type Plan = z.infer<typeof plan>;
const period = z.strictObject({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/) });
const sample = { month: new Date().toISOString().slice(0, 7) };
const plans = (ctx: Context) =>
  ctx.database.native.collection<Plan & { _id: string }>("billing_plans");
async function statement(ctx: Context, month: string) {
  const row = await plans(ctx).findOne(
    { _id: JSON.stringify([ctx.owner, month]) },
    { projection: { _id: 0 } },
  );
  if (!row) throw new NotFoundException("Set a monthly plan first");
  const from = new Date(month + "-01T00:00:00Z");
  const end = new Date(from);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const [usage] = await ctx.database.native
    .collection("operation_metrics")
    .aggregate(
      [
        {
          $match: {
            tenantId: ctx.tenant ?? "default",
            project: ctx.project,
            time: { $gte: from, $lt: end },
            apiKeyId: { $ne: "" },
          },
        },
        { $group: { _id: null, requests: { $sum: "$httpRequests" } } },
      ],
      { maxTimeMS: 3000 },
    )
    .toArray();
  const requests = usage?.requests ?? 0;
  if (!Number.isSafeInteger(requests) || requests < 0) throw new ConflictException();
  const raw =
    BigInt(row.base) +
    BigInt(Math.ceil(Math.max(0, requests - row.included) / 1000)) * BigInt(row.perThousand);
  return {
    month,
    plan: row.name,
    requests,
    cents: raw > BigInt(row.ceiling) ? row.ceiling : Number(raw),
    capped: raw > BigInt(row.ceiling),
    closed: end <= new Date(),
    id: createHash("sha256")
      .update(JSON.stringify([ctx.owner, month]))
      .digest("hex"),
  };
}
export const billing = {
  subscribe: operation(
    "admin:write",
    "Assign a fixed per-month USD plan with a price ceiling",
    period.extend({ plan }),
    {
      ...sample,
      plan: { name: "pro", base: 1000, perThousand: 5, included: 10000, ceiling: 5000 },
    },
    async (ctx, v) => {
      if (v.plan.base > v.plan.ceiling) throw new ConflictException("Base exceeds ceiling");
      try {
        await plans(ctx).insertOne({ _id: JSON.stringify([ctx.owner, v.month]), ...v.plan });
      } catch (e) {
        if ((e as { code?: number }).code === 11000)
          throw new ConflictException("Plan already assigned");
        throw e;
      }
      return { month: v.month };
    },
  ),
  estimate: operation(
    "admin:read",
    "Estimate request charges from retained telemetry",
    period,
    sample,
    async (ctx, v) => statement(ctx, v.month),
  ),
};
