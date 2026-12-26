import { ConflictException, NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import type { Doc } from "./database";
import { openValue, tenantOfOwner } from "../../modules/db/value-cipher";
import type { Database } from "../../modules/db";
const collection = (db: Database) => db.native.collection<Doc>("service_documents");
const key = z.strictObject({ keyId: identifier, id: identifier });
type Input = z.infer<typeof key>;
const ref = (ctx: Context, v: Input) =>
  JSON.stringify([JSON.stringify([ctx.owner, ctx.namespace, v.keyId]), v.id]);
const sample = { keyId: "key-id", id: "record" };
export async function archiveExpired(db: Database) {
  const rows = collection(db);
  const filter = { retention: { $lte: new Date() }, hold: { $ne: true }, archived: { $ne: true } };
  const keys = await rows
    .find(filter, { projection: { _id: 1 } })
    .limit(200)
    .toArray();
  if (keys.length)
    await rows.updateMany(
      { ...filter, _id: { $in: keys.map((k) => k._id) } },
      { $set: { archived: true }, $inc: { version: 1 } },
    );
}
export const governance = {
  inventory: operation(
    "admin:read",
    "List one key's document retention and erasure inventory",
    z.strictObject({ keyId: identifier, after: z.int().nonnegative() }),
    { keyId: "key-id", after: 0 },
    async (ctx, v) => {
      const partition = JSON.stringify([ctx.owner, ctx.namespace, v.keyId]);
      const items = await collection(ctx.database)
        .find(
          { partition, seq: { $gt: v.after } },
          {
            projection: {
              _id: 0,
              id: 1,
              version: 1,
              seq: 1,
              hold: 1,
              classification: 1,
              retention: 1,
              archived: 1,
            },
          },
        )
        .sort({ seq: 1 })
        .limit(100)
        .toArray();
      return { items, next: items.at(-1)?.seq ?? v.after };
    },
  ),
  inspect: operation(
    "admin:read",
    "Inspect masked document metadata",
    key,
    sample,
    async (ctx, v) => {
      const row = await collection(ctx.database).findOne({ _id: ref(ctx, v) });
      if (!row) throw new NotFoundException();
      const doc = JSON.parse(openValue(tenantOfOwner(ctx.owner), row.json));
      const fields = Object.keys(doc).map((name) => ({
        name,
        suspectedPersonal:
          /email|phone|address|passport|name/i.test(name) ||
          (typeof doc[name] === "string" && doc[name].includes("@")),
        value: "••••",
      }));
      return {
        fields,
        version: row.version,
        hold: !!row.hold,
        archived: !!row.archived,
        retention: row.retention,
        classification: row.classification,
      };
    },
  ),
  classify: operation(
    "admin:write",
    "Set a retention deadline and legal hold",
    key.extend({
      version: z.int().positive(),
      classification: z.enum(["internal", "personal", "restricted"]),
      days: z.int().min(0).max(3650),
      hold: z.boolean(),
    }),
    { ...sample, version: 1, classification: "personal", days: 90, hold: true },
    async (ctx, v) => {
      const retention = new Date(Date.now() + v.days * 86400000);
      const saved = await collection(ctx.database).updateOne(
        { _id: ref(ctx, v), version: v.version },
        {
          $set: { classification: v.classification, hold: v.hold, retention },
          $inc: { version: 1 },
        },
      );
      if (!saved.matchedCount) throw new ConflictException();
      return { version: v.version + 1, retention };
    },
  ),
  erase: operation(
    "admin:write",
    "Erase one archived record unless on hold",
    key.extend({ version: z.int().positive() }),
    { ...sample, version: 1 },
    async (ctx, v) => {
      const result = await collection(ctx.database).deleteOne({
        _id: ref(ctx, v),
        version: v.version,
        archived: true,
        hold: { $ne: true },
      });
      if (!result.deletedCount) throw new ConflictException();
      return { erased: true };
    },
  ),
};
