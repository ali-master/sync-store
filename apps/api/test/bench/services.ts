// Run with Bun. Isolate admission and ranking CPU costs from MongoDB and network latency.
import { strict as assert } from "node:assert";
import type { Context } from "../../src/domains/services/operation";
import { protect } from "../../src/domains/services/resilience";
import { search } from "../../src/domains/services/search";

const q = "کتاب فارسی سامانه جستجو ارزش داده پردازش امنیت";
const docs = Array.from({ length: 128 }, (_, id) => ({
  id: String(id).padStart(3, "0"),
  facet: "books",
  text: q + " " + id,
}));
const cursor = { limit: () => cursor, toArray: async () => docs };
const ctx = {
  owner: JSON.stringify(["local", "default"]),
  namespace: "demo",
  actor: "sample",
  database: { native: { collection: () => ({ find: () => cursor, updateOne: async () => {} }) } },
} as unknown as Context;

async function measure(name: string, count: number, run: () => Promise<unknown>) {
  const values: number[] = [];
  for (let round = 0; round < 6; round++) {
    const start = performance.now();
    for (let i = 0; i < count; i++) await run();
    if (round) values.push((1000 * (performance.now() - start)) / count);
  }
  console.log(name, values.sort((a, b) => a - b)[2].toFixed(2), "median µs per call");
}
const noop = async () => 1;
const query = () => search.query.run(ctx, { q });
const { items } = (await query()) as { items: { score: number }[] };
assert.equal(items.length, 20);
assert.equal(items[0].score, 24);
await measure("admission", 20000, () => protect(ctx, "read", noop));
await measure("ranking", 150, query);
