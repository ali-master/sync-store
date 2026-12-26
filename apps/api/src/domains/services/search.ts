import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { partition } from "./database";
import { sealValue, openValue, tenantOfOwner, valueDigest } from "../../modules/db/value-cipher";
export function words(text: string) {
  return [
    ...new Set(
      text
        .normalize("NFKC")
        .toLowerCase()
        .replace(/ك/g, "ک")
        .replace(/[يى]/g, "ی")
        .replace(/[\u064B-\u065F\u0640]/g, "")
        .match(/[\p{L}\p{N}]+/gu) ?? [],
    ),
  ].slice(0, 128);
}
function grams(term: string) {
  const w = Array.from(term).slice(0, 48);
  return w.length < 2 ? w : w.slice(1).map((c, i) => w[i] + c);
}
type Row = {
  _id: string;
  partition: string;
  id: string;
  facet: string;
  text: string;
  tokens: string[];
};
const rows = (ctx: Context) => ctx.database.native.collection<Row>("service_search");
function tokens(ctx: Context, terms: string[]) {
  const tenant = tenantOfOwner(ctx.owner),
    scope = partition(ctx);
  return [...new Set(terms.flatMap(grams))]
    .slice(0, 1024)
    .map((g) => valueDigest(tenant, JSON.stringify([scope, g])));
}
const input = z.strictObject({
  id: identifier,
  text: z.string().min(1).max(2048),
  facet: identifier,
});
type Totals = { _id: string; queries: number; empty: number; truncated: number; results: number };
const counters = (ctx: Context) => ctx.database.native.collection<Totals>("search_metrics");
export const search = {
  stats: operation(
    "search:read",
    "Inspect aggregate counts without retaining query text",
    z.strictObject({}),
    {},
    async (ctx) =>
      (await counters(ctx).findOne({ _id: partition(ctx) }, { projection: { _id: 0 } })) ?? {
        queries: 0,
        empty: 0,
        truncated: 0,
        results: 0,
      },
  ),
  index: operation(
    "search:write",
    "Index a short text and facet",
    input,
    { id: "p1", text: "کتاب فارسی", facet: "books" },
    async (ctx, v) => {
      const p = partition(ctx);
      await rows(ctx).replaceOne(
        { _id: JSON.stringify([p, v.id]) },
        {
          partition: p,
          id: v.id,
          facet: v.facet,
          text: sealValue(tenantOfOwner(ctx.owner), v.text),
          tokens: tokens(ctx, words(v.text)),
        },
        { upsert: true },
      );
      return { indexed: v.id };
    },
  ),
  query: operation(
    "search:read",
    "Rank exact, prefix and approximate matches",
    z.strictObject({ q: z.string().min(2).max(96), facet: identifier.optional() }),
    { q: "كتاب" },
    async (ctx, v) => {
      const terms = words(v.q).slice(0, 8);
      const tenant = tenantOfOwner(ctx.owner);
      const pairs = terms.map(grams);
      const candidates = await rows(ctx)
        .find(
          {
            partition: partition(ctx),
            tokens: { $in: tokens(ctx, terms) },
            ...(v.facet ? { facet: v.facet } : {}),
          },
          { projection: { tokens: 0 }, maxTimeMS: 1500 },
        )
        .limit(129)
        .toArray();
      const matches = candidates
        .slice(0, 128)
        .map((row) => {
          const text = openValue(tenant, row.text);
          const list = words(text);
          let bigrams: Set<string> | undefined;
          const score = terms.reduce((sum, term, i) => {
            if (list.includes(term)) return sum + 3;
            if (list.some((word) => word.startsWith(term))) return sum + 2;
            const set = (bigrams ??= new Set(list.flatMap(grams)));
            return sum + pairs[i].filter((pair) => set.has(pair)).length / pairs[i].length;
          }, 0);
          return {
            id: row.id,
            text,
            facet: row.facet,
            score,
            highlights: list.filter((w) => terms.some((t) => w.startsWith(t))).slice(0, 10),
          };
        })
        .filter((m) => m.score >= 0.3)
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      const facets: Record<string, number> = Object.create(null);
      for (const m of matches) facets[m.facet] = (facets[m.facet] ?? 0) + 1;
      await counters(ctx).updateOne(
        { _id: partition(ctx) },
        {
          $inc: {
            queries: 1,
            empty: matches.length ? 0 : 1,
            truncated: candidates.length > 128 ? 1 : 0,
            results: Math.min(20, matches.length),
          },
        },
        { upsert: true },
      );
      return { items: matches.slice(0, 20), facets, truncated: candidates.length > 128 };
    },
  ),
};
