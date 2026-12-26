import * as z from "zod";
import { ConflictException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { encodeStorageJson } from "../server-storage/json";
import { type Context, key, operation, ttl } from "./operation";

type Entry = {
  _id: string;
  owner: string;
  namespace: string;
  key: string;
  json?: string;
  lease?: string;
  expiresAt: Date;
};
function entries({ database }: Context) {
  return database.native.collection<Entry>("service_cache", { writeConcern: { w: "majority" } });
}
function address({ owner, namespace }: Context, key: string) {
  return { _id: JSON.stringify([owner, namespace, key]), owner, namespace, key };
}
const lookup = z.strictObject({ key });
const sample = { key: "popular-products" };
async function read(ctx: Context, key: string) {
  const row = await entries(ctx).findOne({
    ...address(ctx, key),
    expiresAt: { $gt: new Date() },
    json: { $exists: true },
  });
  return row?.json
    ? {
        hit: true,
        value: JSON.parse(openValue(tenantOfOwner(ctx.owner), row.json)),
        expiresAt: row.expiresAt,
      }
    : { hit: false };
}
export const cache = {
  get: operation(
    "cache:read",
    "Read a live cached value and its expiration.",
    lookup,
    sample,
    (ctx, i) => read(ctx, i.key),
  ),
  reserve: operation(
    "cache:write",
    "Reserve a missing entry for one loader for up to 30 seconds.",
    lookup,
    sample,
    async (ctx, i) => {
      const lease = randomUUID();
      try {
        await entries(ctx).updateOne(
          { ...address(ctx, i.key), expiresAt: { $lte: new Date() } },
          { $set: { lease, expiresAt: new Date(Date.now() + 30000) }, $unset: { json: 1 } },
          { upsert: true },
        );
        return { lease };
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        return { busy: true };
      }
    },
  ),
  put: operation(
    "cache:write",
    "Store a value with a TTL or complete an active reservation.",
    z.strictObject({ key, value: z.json(), ttl, lease: z.uuid().optional() }),
    { ...sample, value: ["item"], ttl: 300 },
    async (ctx, i) => {
      const json = sealValue(tenantOfOwner(ctx.owner), encodeStorageJson(i.value, "Cache value"));
      const expiresAt = new Date(Date.now() + 1000 * i.ttl);
      const result = await entries(ctx).updateOne(
        {
          ...address(ctx, i.key),
          ...(i.lease ? { lease: i.lease, expiresAt: { $gt: new Date() } } : {}),
        },
        { $set: { json, expiresAt }, $unset: { lease: 1 } },
        { upsert: !i.lease },
      );
      if (!result.matchedCount && !result.upsertedCount)
        throw new ConflictException("Cache reservation expired");
      return { expiresAt };
    },
  ),
  invalidate: operation(
    "cache:write",
    "Invalidate one key or cancel only your reservation.",
    z.strictObject({ key, lease: z.uuid().optional() }),
    sample,
    async (ctx, i) => ({
      deleted:
        (
          await entries(ctx).deleteOne({
            ...address(ctx, i.key),
            ...(i.lease ? { lease: i.lease } : {}),
          })
        ).deletedCount === 1,
    }),
  ),
  list: operation(
    "cache:read",
    "Inspect up to 100 live keys without loading values or reservation secrets.",
    z.strictObject({}),
    {},
    async (ctx) =>
      entries(ctx)
        .find(
          { owner: ctx.owner, namespace: ctx.namespace, expiresAt: { $gt: new Date() } },
          { projection: { _id: 0, key: 1, expiresAt: 1 } },
        )
        .sort({ expiresAt: 1 })
        .limit(100)
        .toArray(),
  ),
};
