import * as z from "zod";
import { NotFoundException } from "@nestjs/common";
import { operation, identifier, type Context } from "./operation";
import { KvService } from "../kv/kv.service";
type Rule = { _id: string; keys: string[]; fresh: number; stale: number };
const rules = (ctx: Context) => ctx.database.native.collection<Rule>("edge_policies");
const id = (ctx: Context) => JSON.stringify([ctx.owner, ctx.namespace]);
const seconds = z.int().min(0).max(3600);
export const edge = {
  policy: operation(
    "admin:read",
    "Inspect keys explicitly published to edge workers",
    z.strictObject({}),
    {},
    async (ctx) => (await rules(ctx).findOne({ _id: id(ctx) })) ?? { keys: [], fresh: 0, stale: 0 },
  ),
  publish: operation(
    "admin:write",
    "Replace public key allow-list and cache windows",
    z.strictObject({ keys: z.array(identifier).max(128), fresh: seconds, stale: seconds }),
    { keys: ["theme"], fresh: 30, stale: 60 },
    async (ctx, v) => {
      await rules(ctx).replaceOne({ _id: id(ctx) }, v, { upsert: true });
      return v;
    },
  ),
  fetch: operation(
    "edge:read",
    "Fetch one published value and cache windows",
    z.strictObject({ key: identifier }),
    { key: "theme" },
    async (ctx, v) => {
      const policy = await rules(ctx).findOne({ _id: id(ctx), keys: v.key });
      if (!policy) throw new NotFoundException();
      const entry = await new KvService(ctx.database).get(ctx.owner, ctx.namespace, v.key);
      const fresh = policy.fresh,
        stale = policy.stale;
      return { value: entry.value, fresh, stale, expiresAt: entry.expiresAt };
    },
  ),
};
