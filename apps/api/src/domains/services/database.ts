import { ConflictException, PayloadTooLargeException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { assertSchema } from "./schema";
import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { encodeStorageJson } from "../server-storage/json";

export function partition(ctx: Context) {
  return JSON.stringify([ctx.owner, ctx.namespace, ctx.actor]);
}
export type Doc = {
  archived?: boolean;
  hold?: boolean;
  retention?: Date;
  classification?: string;
  _id: string;
  partition: string;
  id: string;
  tag: string;
  version: number;
  seq: number;
  json: string;
};
const docs = (ctx: Context) => ctx.database.native.collection<Doc>("service_documents");
const write = z.strictObject({
  id: identifier,
  tag: identifier,
  version: z.int().nonnegative(),
  value: z.record(identifier, z.json()),
});
const page = z.strictObject({
  waitMs: z.int().min(0).max(3000).optional(),
  after: z.int().nonnegative(),
  tag: identifier.optional(),
});
export const database = {
  list: operation(
    "database:read",
    "Read up to 32 changed records after a cursor",
    page,
    { after: 0 },
    async (ctx, v) => {
      const filter = {
        partition: partition(ctx),
        archived: { $ne: true },
        seq: { $gt: v.after },
        ...(v.tag ? { tag: v.tag } : {}),
      };
      const load = () =>
        docs(ctx).find(filter, { maxTimeMS: 2000 }).sort({ seq: 1 }).limit(32).toArray();
      let rows = await load();
      if (!rows.length && v.waitMs) {
        const stream = docs(ctx).watch(
          [
            {
              $match: {
                "fullDocument.partition": filter.partition,
                "fullDocument.seq": filter.seq,
                ...(v.tag ? { "fullDocument.tag": v.tag } : {}),
              },
            },
            { $project: { _id: 1 } },
          ],
          { maxAwaitTimeMS: v.waitMs, fullDocument: "updateLookup", batchSize: 1 },
        );
        try {
          // Establish the cursor before rechecking the gap between the first read and subscription.
          await stream.tryNext();
          rows = await load();
          if (!rows.length) {
            await stream.tryNext();
            rows = await load();
          }
        } finally {
          await stream.close();
        }
      }
      return {
        items: rows.map(({ id, tag, version, seq, json }) => ({
          id,
          tag,
          version,
          seq,
          value: JSON.parse(openValue(tenantOfOwner(ctx.owner), json)),
        })),
        next: rows.at(-1)?.seq ?? v.after,
      };
    },
  ),
  aggregate: operation(
    "database:read",
    "Count live documents grouped by tag",
    z.strictObject({ limit: z.int().min(1).max(100) }),
    { limit: 20 },
    async (ctx, v) =>
      docs(ctx)
        .aggregate(
          [
            { $match: { partition: partition(ctx), archived: { $ne: true } } },
            { $group: { _id: "$tag", count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
            { $limit: v.limit },
            { $project: { _id: 0, tag: "$_id", count: 1 } },
          ],
          { maxTimeMS: 2000, allowDiskUse: false },
        )
        .toArray(),
  ),
  count: operation(
    "database:read",
    "Count documents for a tag",
    z.strictObject({ tag: identifier }),
    { tag: "stock" },
    async (ctx, v) => ({
      count: await docs(ctx).countDocuments(
        { partition: partition(ctx), archived: { $ne: true }, tag: v.tag },
        { maxTimeMS: 2000 },
      ),
    }),
  ),
  put: operation(
    "database:write",
    "Validate and commit a document revision",
    write,
    { id: "sku-1", tag: "stock", version: 0, value: { stock: 2 } },
    async (ctx, v) => {
      const text = encodeStorageJson(v.value, "KV value");
      if (Buffer.byteLength(text) > 16384) throw new PayloadTooLargeException();
      const json = sealValue(tenantOfOwner(ctx.owner), text);
      const p = partition(ctx),
        _id = JSON.stringify([p, v.id]);
      return inMutation(ctx.database, async () => {
        const session = mutationSession.getStore();
        await assertSchema(ctx.database, ctx.owner, ctx.namespace, v.value);
        const existing = await docs(ctx).findOne(
          { _id },
          { session, projection: { version: 1, hold: 1, archived: 1 } },
        );
        if (existing?.hold || existing?.archived || (existing?.version ?? 0) !== v.version)
          throw new ConflictException();
        const counter = await ctx.database.native
          .collection<{ _id: string; seq: number }>("document_sequences")
          .findOneAndUpdate(
            { _id: p },
            { $inc: { seq: 1 } },
            { returnDocument: "after", upsert: true, session },
          );
        const version = v.version + 1,
          seq = counter!.seq;
        await docs(ctx).updateOne(
          { _id },
          { $set: { partition: p, id: v.id, tag: v.tag, version, seq, json } },
          { upsert: true, session },
        );
        return { version, seq };
      });
    },
  ),
};
