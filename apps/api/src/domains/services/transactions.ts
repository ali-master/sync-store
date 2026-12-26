import { createHash } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { KvService } from "../kv/kv.service";
import { pubsub } from "./pubsub";

const input = z.strictObject({
  compensates: identifier.optional(),
  id: identifier,
  entries: z
    .array(z.strictObject({ key: identifier, value: z.json() }))
    .min(1)
    .max(16),
  message: z.json(),
  event: z.json(),
});
const sample = {
  id: "checkout-1",
  entries: [{ key: "order-1", value: "paid" }],
  message: { order: 1 },
  event: { paid: true },
};
type Receipt = {
  _id: string;
  fingerprint: string;
  compensatedBy?: string;
  job: string;
  sequence: number;
  at: Date;
};
const receipts = (ctx: Context) => ctx.database.native.collection<Receipt>("service_transactions");
const key = (ctx: Context, id: string) => JSON.stringify([ctx.owner, ctx.namespace, id]);
export const transactions = {
  status: operation(
    "admin:read",
    "Inspect a committed transaction by request ID",
    z.strictObject({ id: identifier }),
    { id: sample.id },
    async (ctx, v) => ({
      receipt: await receipts(ctx).findOne(
        { _id: key(ctx, v.id) },
        { projection: { fingerprint: 0, _id: 0 } },
      ),
    }),
  ),
  commit: operation(
    "admin:write",
    "Commit values, a queue job and an event together",
    input,
    sample,
    async (ctx, v) => {
      const fingerprint = createHash("sha256").update(JSON.stringify(v)).digest("hex");
      const _id = key(ctx, v.id);
      const kv = new KvService(ctx.database);
      return inMutation(ctx.database, async () => {
        const session = mutationSession.getStore();
        if (v.compensates) {
          const prior = key(ctx, v.compensates);
          const origin = await receipts(ctx).findOne({ _id: prior }, { session });
          if (
            !origin ||
            v.compensates === v.id ||
            (origin.compensatedBy && origin.compensatedBy !== v.id)
          )
            throw new ConflictException("Missing or already compensated transaction");
          await receipts(ctx).updateOne(
            { _id: prior },
            { $set: { compensatedBy: v.id } },
            { session },
          );
        }
        const current = await receipts(ctx).findOne({ _id }, { session });
        if (current) {
          if (current.fingerprint !== fingerprint)
            throw new ConflictException("Transaction ID reused");
          return { job: current.job, sequence: current.sequence, replayed: true };
        }
        for (const entry of v.entries)
          await kv.put(ctx.owner, ctx.namespace, entry.key, { value: entry.value }, session);
        const { id: job } = await ctx.queues.send(
          ctx.owner,
          ctx.namespace,
          { value: v.message },
          session,
        );
        const { seq: sequence } = (await pubsub.publish.run(ctx, { value: v.event })) as {
          seq: number;
        };
        await receipts(ctx).insertOne(
          { _id, fingerprint, job, sequence, at: new Date() },
          { session },
        );
        return { job, sequence, replayed: false };
      });
    },
  ),
};
