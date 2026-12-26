import { ConflictException, ForbiddenException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { encodeStorageJson } from "../server-storage/json";

const region = identifier.max(32);
const policy = z.strictObject({
  local: region,
  allowed: z.array(region).min(1).max(16),
  primary: region.nullable(),
});
const sample = { local: "eu", allowed: ["eu", "us"], primary: "eu" };
const change = z.strictObject({
  key: identifier,
  counter: z.int().positive().max(1e12),
  source: region,
  value: z.json(),
});
type Config = z.infer<typeof policy> & { _id: string; version: number };
type Replica = { _id: string; counter: number; source: string; json: string; at: Date };
const configs = (ctx: Context) => ctx.database.native.collection<Config>("region_configs");
const data = (ctx: Context) => ctx.database.native.collection<Replica>("region_values");
const id = (ctx: Context, key = "") => JSON.stringify([ctx.owner, ctx.namespace, key]);
async function config(ctx: Context) {
  const cfg = await configs(ctx).findOne({ _id: id(ctx) });
  if (!cfg) throw new ForbiddenException("Configure region first");
  return cfg;
}
async function apply(ctx: Context, v: z.infer<typeof change>, cfg: Config) {
  if (!cfg.allowed.includes(v.source) || (cfg.primary && cfg.primary !== v.source))
    throw new ForbiddenException("Region denied");
  const _id = id(ctx, v.key);
  const json = sealValue(tenantOfOwner(ctx.owner), encodeStorageJson(v.value, "KV value"));
  const stamp = { source: v.source, counter: v.counter };
  try {
    await data(ctx).updateOne(
      {
        _id,
        $or: [{ counter: { $lt: v.counter } }, { counter: v.counter, source: { $lt: v.source } }],
      },
      { $set: { json, ...stamp, at: new Date() } },
      { upsert: true },
    );
    return { applied: true, ...stamp };
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    return { applied: false, ...stamp };
  }
}
export const regions = {
  configure: operation(
    "admin:write",
    "Set allowed peers and primary. Null selects active-active",
    policy.extend({ version: z.int().nonnegative() }),
    { ...sample, version: 0 },
    async (ctx, v) => {
      if (!v.allowed.includes(v.local) || (v.primary && !v.allowed.includes(v.primary)))
        throw new ForbiddenException();
      const version = v.version + 1;
      try {
        const r = await configs(ctx).replaceOne(
          { _id: id(ctx), version: v.version },
          { ...v, version },
          { upsert: !v.version },
        );
        if (r.matchedCount || r.upsertedCount) return { version };
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
      }
      throw new ConflictException();
    },
  ),
  status: operation("admin:read", "Inspect routing policy", z.strictObject({}), {}, config),
  write: operation(
    "admin:write",
    "Commit a local replica value",
    z.strictObject({ key: identifier, value: z.json() }),
    { key: "theme", value: "dark" },
    async (ctx, v) => {
      const cfg = await config(ctx);
      const current = await data(ctx).findOne({ _id: id(ctx, v.key) });
      const result = await apply(
        ctx,
        { ...v, source: cfg.local, counter: (current?.counter ?? 0) + 1 },
        cfg,
      );
      if (!result.applied) throw new ConflictException();
      return result;
    },
  ),
  pull: operation(
    "admin:read",
    "Export a record to an allowed peer",
    z.strictObject({ key: identifier, peer: region }),
    { key: "theme", peer: "us" },
    async (ctx, v) => {
      const cfg = await config(ctx);
      if (!cfg.allowed.includes(v.peer)) throw new ForbiddenException();
      const row = await data(ctx).findOne({ _id: id(ctx, v.key) });
      return {
        record: row
          ? {
              key: v.key,
              source: row.source,
              counter: row.counter,
              value: JSON.parse(openValue(tenantOfOwner(ctx.owner), row.json)),
            }
          : null,
      };
    },
  ),
  merge: operation(
    "admin:write",
    "Merge by logical revision then region ID",
    change,
    { key: "theme", counter: 1, source: "eu", value: "dark" },
    async (ctx, v) => apply(ctx, v, await config(ctx)),
  ),
};
