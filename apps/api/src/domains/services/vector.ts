import { BadRequestException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { partition } from "./database";
import { words } from "./search";
import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";

const query = z.strictObject({
  model: identifier,
  tag: identifier,
  vector: z.array(z.number().min(-1e8).max(1e8)).min(2).max(1536),
  text: z.string().max(2048),
});
const sample = { model: "demo-v1", tag: "help", vector: [1, 0], text: "offline" };
function normalize(v: number[]) {
  const length = Math.hypot(...v);
  if (length < 1e-12) throw new BadRequestException("Zero vector");
  return v.map((x) => x / length);
}
type Row = {
  _id: string;
  partition: string;
  id: string;
  model: string;
  tag: string;
  dimensions: number;
  json: string;
};
const rows = (ctx: Context) => ctx.database.native.collection<Row>("service_vectors");
export const vector = {
  upsert: operation(
    "vector:write",
    "Index an embedding and a short passage",
    query.extend({ id: identifier }),
    { ...sample, id: "guide" },
    async (ctx, v) => {
      const p = partition(ctx),
        json = sealValue(
          tenantOfOwner(ctx.owner),
          JSON.stringify({ vector: normalize(v.vector), text: v.text }),
        );
      await rows(ctx).replaceOne(
        { _id: JSON.stringify([p, v.model, v.id]) },
        { partition: p, id: v.id, model: v.model, dimensions: v.vector.length, tag: v.tag, json },
        { upsert: true },
      );
      return { indexed: v.id };
    },
  ),
  nearest: operation(
    "vector:read",
    "Retrieve passages by cosine and token overlap",
    query.extend({
      candidates: z.array(identifier).min(1).max(512).optional(),
      limit: z.int().min(1).max(32),
    }),
    { ...sample, limit: 5 },
    async (ctx, v) => {
      const unit = normalize(v.vector),
        terms = words(v.text);
      const filter = {
        ...(v.candidates ? { id: { $in: v.candidates } } : {}),
        partition: partition(ctx),
        model: v.model,
        tag: v.tag,
        dimensions: unit.length,
      };
      const hits: { id: string; text: string; score: number }[] = [];
      const cursor = rows(ctx).find(filter, { maxTimeMS: 2000 }).sort({ id: 1 }).limit(513);
      for await (const row of cursor) {
        if (hits.length === 512) break;
        const data = JSON.parse(openValue(tenantOfOwner(ctx.owner), row.json));
        const cosine = unit.reduce((sum, x, i) => sum + x * data.vector[i], 0);
        const tokens = new Set(terms.length ? words(data.text) : []);
        const score = terms.length
          ? 0.8 * cosine + (0.2 * terms.filter((t) => tokens.has(t)).length) / terms.length
          : cosine;
        hits.push({ id: row.id, text: data.text, score });
      }
      return {
        items: hits.sort((a, b) => b.score - a.score).slice(0, v.limit),
        scanned: hits.length,
        atLimit: hits.length === 512,
      };
    },
  ),
};
