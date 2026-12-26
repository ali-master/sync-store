import { gzipSync, gunzipSync } from "node:zlib";
import { BadRequestException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { partition } from "./database";
import { words } from "./search";
import { openValue, sealValue, tenantOfOwner, valueDigest } from "../../modules/db/value-cipher";
const kind = z.enum(["short", "long", "episodic"]);
const vector = z.array(z.number().min(-1e6).max(1e6)).min(2).max(1024);
const text = z.string().trim().min(1).max(4096);
const input = z.strictObject({
  subject: identifier,
  kind,
  text,
  embedding: vector.optional(),
  model: identifier.optional(),
});
const sample = { subject: "user-1", kind: "short" as const, text: "Prefers dark mode" };
type Row = { _id: string; partition: string; at: Date; expires: Date; blob: string };
const rows = (ctx: Context) => ctx.database.native.collection<Row>("agent_memories");
const group = (ctx: Context, v: { subject: string; kind: string }) =>
  JSON.stringify([partition(ctx), v.subject, v.kind]);
function unit({ embedding: v, model }: z.infer<typeof input>) {
  if (!!v !== !!model) throw new BadRequestException("Pair embedding with model");
  if (!v) return [];
  const size = Math.hypot(...v);
  if (!size) throw new BadRequestException("Zero embedding");
  return v.map((t) => t / size);
}
export const memory = {
  remember: operation(
    "memory:write",
    "Compress and deduplicate a scoped memory",
    input.extend({ seconds: z.int().min(1).max(31536000) }),
    { ...sample, seconds: 3600 },
    async (ctx, v) => {
      const tenant = tenantOfOwner(ctx.owner),
        p = group(ctx, v);
      const id = valueDigest(tenant, JSON.stringify([p, v.text.normalize("NFC"), v.model]));
      const packed = gzipSync(
        JSON.stringify({ text: v.text, vector: unit(v), model: v.model }),
      ).toString("base64");
      const expires = new Date(
        Date.now() + Math.min(v.seconds, v.kind === "short" ? 86400 : 31536000) * 1000,
      );
      await rows(ctx).replaceOne(
        { _id: id },
        { partition: p, at: new Date(), expires, blob: sealValue(tenant, packed) },
        { upsert: true },
      );
      return { id, expires };
    },
  ),
  recall: operation(
    "memory:read",
    "Rank up to 100 recent memories for one subject",
    input,
    sample,
    async (ctx, v) => {
      const q = unit(v),
        terms = q.length ? [] : words(v.text),
        tenant = tenantOfOwner(ctx.owner);
      const list = await rows(ctx)
        .find({ partition: group(ctx, v), expires: { $gt: new Date() } })
        .sort({ at: -1 })
        .limit(100)
        .toArray();
      return list
        .map((row) => {
          const item = JSON.parse(
            gunzipSync(Buffer.from(openValue(tenant, row.blob), "base64"), {
              maxOutputLength: 131072,
            }).toString(),
          );
          let score = 0;
          if (!q.length) {
            const set = new Set(words(item.text));
            score = terms.filter((t) => set.has(t)).length;
          } else if (v.model === item.model && q.length === item.vector.length) {
            score = q.reduce((sum, n, i) => sum + n * item.vector[i], 0);
          }
          return { id: row._id, text: item.text, at: row.at, score };
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
    },
  ),
  purge: operation(
    "memory:write",
    "Erase all memory kinds for one subject under this agent key",
    z.strictObject({ subject: identifier, confirm: identifier }),
    { subject: "user-1", confirm: "confirm-subject" },
    async (ctx, v) => {
      if (v.confirm !== v.subject) throw new BadRequestException("Confirm the subject");
      const partitions = kind.options.map((k) => group(ctx, { subject: v.subject, kind: k }));
      const result = await rows(ctx).deleteMany({ partition: { $in: partitions } });
      return { deleted: result.deletedCount };
    },
  ),
  forget: operation(
    "memory:write",
    "Delete one memory from the selected subject",
    z.strictObject({ subject: identifier, kind, id: z.string().regex(/^[0-9a-f]{64}$/) }),
    { subject: sample.subject, kind: "short", id: "0".repeat(64) },
    async (ctx, v) => ({
      deleted:
        (await rows(ctx).deleteOne({ _id: v.id, partition: group(ctx, v) })).deletedCount === 1,
    }),
  ),
};
