import { randomUUID } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import * as z from "zod";
import type { ResumeToken } from "mongodb";
import { identifier, operation, type Context } from "./operation";
import { KV_COLLECTION } from "../kv/kv.indexes";

type Batch = {
  id: string;
  events: { id: string; key: string; action: string }[];
  token: ResumeToken;
};
type Cursor = { _id: string; revision: number; token?: ResumeToken; batch?: Batch };
const cursors = (ctx: Context) => ctx.database.native.collection<Cursor>("cdc_checkpoints");
const key = (ctx: Context, consumer: string) =>
  JSON.stringify([ctx.owner, ctx.namespace, consumer]);
const input = z.strictObject({ consumer: identifier });
function result(batch?: Batch) {
  return { batch: batch?.id ?? null, events: batch?.events ?? [] };
}
export const cdc = {
  poll: operation(
    "admin:write",
    "Read or replay up to 32 KV changes",
    input,
    { consumer: "analytics" },
    async (ctx, v) => {
      const _id = key(ctx, v.consumer);
      const row = await cursors(ctx).findOneAndUpdate(
        { _id },
        { $setOnInsert: { revision: 0 } },
        { upsert: true, returnDocument: "after" },
      );
      if (row?.batch) return result(row.batch);
      const prefix = JSON.stringify([ctx.owner, ctx.namespace]).slice(0, -1) + ",";
      const stream = ctx.database.native
        .collection<{ _id: string }>(KV_COLLECTION)
        .watch(
          [
            {
              $match: {
                operationType: { $in: ["insert", "update", "replace", "delete"] },
                $expr: { $eq: [{ $indexOfBytes: ["$documentKey._id", { $literal: prefix }] }, 0] },
              },
            },
            { $project: { documentKey: 1, operationType: 1 } },
          ],
          { resumeAfter: row?.token, maxAwaitTimeMS: 150, batchSize: 32 },
        );
      try {
        const events: Batch["events"] = [];
        for (let i = 0; i < 32; i++) {
          const e = await stream.tryNext();
          if (!e) break;
          if (!("documentKey" in e)) throw new ConflictException();
          const [owner, namespace, k] = JSON.parse(String(e.documentKey._id));
          if (owner !== ctx.owner || namespace !== ctx.namespace) throw new ConflictException();
          events.push({ id: JSON.stringify(e._id), key: k, action: e.operationType });
        }
        const token = stream.resumeToken;
        if (!token && events.length) throw new ConflictException();
        const batch = events.length ? { id: randomUUID(), events, token } : undefined;
        const update = batch ? { batch } : { token };
        const saved = await cursors(ctx).updateOne(
          { _id, revision: row!.revision },
          { $set: update, $inc: { revision: 1 } },
        );
        if (!saved.matchedCount) throw new ConflictException();
        return result(batch);
      } finally {
        await stream.close();
      }
    },
  ),
  ack: operation(
    "admin:write",
    "Checkpoint after downstream delivery",
    input.extend({ batch: z.uuid() }),
    { consumer: "analytics", batch: "00000000-0000-4000-8000-000000000000" },
    async (ctx, v) => {
      const ok = await cursors(ctx).updateOne({ _id: key(ctx, v.consumer), "batch.id": v.batch }, [
        { $set: { token: "$batch.token", revision: { $add: ["$revision", 1] } } },
        { $unset: "batch" },
      ]);
      if (!ok.matchedCount) throw new ConflictException("Unknown batch");
      return { acknowledged: true };
    },
  ),
};
