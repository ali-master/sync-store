import { randomUUID } from "node:crypto";
import * as z from "zod";
import { type Context, key, operation } from "./operation";
const lease = z.uuid();
const seconds = z.number().int().min(1).max(300);
function locks(ctx: Context) {
  return ctx.database.native.collection<{ _id: string; lease: string; fence: number; until: Date }>(
    "service_locks",
    { writeConcern: { w: "majority" } },
  );
}
function address(ctx: Context, name: string) {
  return JSON.stringify([ctx.owner, ctx.namespace, name]);
}
const sample = { key: "invoice-42" };
export const locksService = {
  inspect: operation(
    "locks:read",
    "Inspect a lock without revealing the owner token.",
    z.strictObject({ key }),
    sample,
    async (ctx, i) => {
      const row = await locks(ctx).findOne(
        { _id: address(ctx, i.key), $expr: { $gt: ["$until", "$$NOW"] } },
        { projection: { until: 1, fence: 1, _id: 0 } },
      );
      return { held: !!row, ...row };
    },
  ),
  acquire: operation(
    "locks:write",
    "Acquire a lease with a monotonically increasing fencing number.",
    z.strictObject({ key, seconds }),
    { ...sample, seconds: 30 },
    async (ctx, i) => {
      try {
        const lease = randomUUID();
        const free = { $lte: [{ $ifNull: ["$until", new Date(0)] }, "$$NOW"] };
        const row = await locks(ctx).findOneAndUpdate(
          { _id: address(ctx, i.key) },
          [
            {
              $set: {
                lease: { $cond: [free, lease, "$lease"] },
                until: { $cond: [free, { $add: ["$$NOW", i.seconds * 1000] }, "$until"] },
                fence: { $cond: [free, { $add: [{ $ifNull: ["$fence", 0] }, 1] }, "$fence"] },
              },
            },
          ],
          { upsert: true, returnDocument: "after", projection: { _id: 0 } },
        );
        return row?.lease === lease ? { acquired: true, ...row } : { acquired: false };
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
        return { acquired: false };
      }
    },
  ),
  renew: operation(
    "locks:write",
    "Extend the current unexpired lease.",
    z.strictObject({ key, lease, seconds }),
    { ...sample, lease: "00000000-0000-4000-8000-000000000000", seconds: 30 },
    async (ctx, i) => ({
      renewed:
        (
          await locks(ctx).updateOne(
            { _id: address(ctx, i.key), lease: i.lease, $expr: { $gt: ["$until", "$$NOW"] } },
            [{ $set: { until: { $add: ["$$NOW", i.seconds * 1000] } } }],
          )
        ).matchedCount === 1,
    }),
  ),
  release: operation(
    "locks:write",
    "Release only the supplied lease, retaining its fencing counter.",
    z.strictObject({ key, lease }),
    { ...sample, lease: "00000000-0000-4000-8000-000000000000" },
    async (ctx, i) => ({
      released:
        (
          await locks(ctx).updateOne(
            { _id: address(ctx, i.key), lease: i.lease },
            { $set: { until: new Date(0) }, $unset: { lease: 1 } },
          )
        ).matchedCount === 1,
    }),
  ),
};
