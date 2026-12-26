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
function unit(v?: number[]) {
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
      if (!!v.embedding !== !!v.model) throw new BadRequestException("Pair embedding with model");
      const tenant = tenantOfOwner(ctx.owner),
        p = group(ctx, v);
      const id = valueDigest(tenant, JSON.stringify([p, v.text.normalize("NFC"), v.model]));
      const packed = gzipSync(
        JSON.stringify({ text: v.text, vector: unit(v.embedding), model: v.model }),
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
      const q = unit(v.embedding),
        terms = words(v.text);
      const list = await rows(ctx)
        .find({ partition: group(ctx, v), expires: { $gt: new Date() } })
        .sort({ at: -1 })
        .limit(100)
        .toArray();
      return list
        .map((row) => {
          const item = JSON.parse(
            gunzipSync(Buffer.from(openValue(tenantOfOwner(ctx.owner), row.blob), "base64"), {
              maxOutputLength: 131072,
            }).toString(),
          );
          const set = new Set(words(item.text));
          const score = q.length
            ? v.model && v.model === item.model && q.length === item.vector.length
              ? q.reduce((sum, n, i) => sum + n * item.vector[i], 0)
              : -1
            : terms.filter((t) => set.has(t)).length;
          return { id: row._id, text: item.text, at: row.at, score };
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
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
