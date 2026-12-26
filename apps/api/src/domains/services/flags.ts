import { createHash } from "node:crypto";
import * as z from "zod";
import { identifier, key, operation, type Context } from "./operation";

const settings = z.strictObject({
  name: identifier,
  enabled: z.boolean(),
  percent: z.number().int().min(0).max(100),
  users: z.array(key).max(500).default([]),
});
type Flag = z.output<typeof settings> & { _id: string; owner: string; namespace: string };
const table = (ctx: Context) => ctx.database.native.collection<Flag>("service_flags");
const id = (ctx: Context, name: string) => JSON.stringify([ctx.owner, ctx.namespace, name]);
export const flags = {
  evaluate: operation(
    "flags:read",
    "Evaluate a deterministic rollout for the authenticated subject.",
    z.strictObject({ name: identifier, user: key.optional() }),
    { name: "new-search" },
    async (ctx, i) => {
      const flag = await table(ctx).findOne({ _id: id(ctx, i.name) });
      const user = ctx.subject ?? i.user ?? ctx.actor;
      const bucket =
        createHash("sha256")
          .update(JSON.stringify([id(ctx, i.name), user]))
          .digest()
          .readUInt32BE() /
        2 ** 32;
      return {
        enabled: !!flag?.enabled && (flag.users.includes(user) || bucket < flag.percent / 100),
      };
    },
  ),
  list: operation(
    "flags:write",
    "Inspect up to 100 rollout configurations including explicit users.",
    z.strictObject({}),
    {},
    async (ctx) =>
      table(ctx)
        .find({ owner: ctx.owner, namespace: ctx.namespace }, { projection: { owner: 0, _id: 0 } })
        .limit(100)
        .toArray(),
  ),
  save: operation(
    "flags:write",
    "Set a deterministic rollout and explicit early-access users.",
    settings,
    { name: "new-search", enabled: true, percent: 10, users: [] },
    async (ctx, i) => {
      await table(ctx).updateOne(
        { _id: id(ctx, i.name) },
        { $set: { owner: ctx.owner, namespace: ctx.namespace, ...i } },
        { upsert: true },
      );
      return { saved: true };
    },
  ),
  remove: operation(
    "flags:write",
    "Delete a feature flag. Missing flags evaluate to false.",
    z.strictObject({ name: identifier }),
    { name: "new-search" },
    async (ctx, i) => ({
      removed: (await table(ctx).deleteOne({ _id: id(ctx, i.name) })).deletedCount === 1,
    }),
  ),
};
