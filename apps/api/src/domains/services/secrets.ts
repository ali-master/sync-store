import { randomBytes, createHash } from "node:crypto";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { openValue, sealValue, protectsTenant, tenantOfOwner } from "../../modules/db/value-cipher";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { identifier, operation, type Context } from "./operation";

type Target = { owner: string; namespace: string; name: string };
type Version = Target & {
  _id: string;
  actor: string;
  version: number;
  at: Date;
  expires: Date;
  seconds: number;
  cipher: string;
};
const target = (ctx: Context, name: string) => ({
  owner: ctx.owner,
  namespace: ctx.namespace,
  name,
});
const versions = (ctx: Context) => ctx.database.native.collection<Version>("secret_versions");
const latest = (ctx: Context, name: string) =>
  versions(ctx).findOne(target(ctx, name), {
    sort: { version: -1 },
    session: mutationSession.getStore(),
  });
async function rotate(
  ctx: Context,
  name: string,
  version: number,
  seconds: number,
  value?: string,
) {
  const tenant = tenantOfOwner(ctx.owner);
  if (!protectsTenant(tenant)) throw new ForbiddenException("Tenant value encryption required");
  const id = JSON.stringify([ctx.owner, ctx.namespace, name, version + 1]);
  const at = new Date(),
    expires = new Date(+at + seconds * 1000);
  const cipher = sealValue(
    tenant,
    JSON.stringify({ id, value: value ?? randomBytes(32).toString("base64url") }),
  );
  try {
    await versions(ctx).insertOne(
      {
        ...target(ctx, name),
        _id: id,
        actor: ctx.operator ?? ctx.actor,
        version: version + 1,
        at,
        expires,
        seconds,
        cipher,
      },
      { session: mutationSession.getStore() },
    );
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ConflictException("Version conflict");
    throw e;
  }
  return { version: version + 1, expires };
}
const rotation = z.strictObject({
  name: identifier,
  version: z.int().nonnegative(),
  seconds: z.int().min(60).max(31536000),
});
const sample = { name: "signing", version: 0, seconds: 86400 };
async function change(ctx: Context, v: z.infer<typeof rotation> & { value?: string }) {
  if (((await latest(ctx, v.name))?.version ?? 0) !== v.version)
    throw new ConflictException("Version conflict");
  return rotate(ctx, v.name, v.version, v.seconds, v.value);
}
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
type Lease = Target & { _id: string; actor: string; expires: Date; version: number; used?: Date };
export const secretAccess = {
  put: operation(
    "secrets:write",
    "Import a sensitive value",
    rotation.extend({ value: z.string().min(1).max(8192) }),
    { ...sample, value: "example" },
    change,
  ),
  lease: operation(
    "secrets:read",
    "Issue one single-use credential",
    z.strictObject({ name: identifier }),
    { name: "signing" },
    async (ctx, v) => {
      const current = await latest(ctx, v.name);
      if (!current) throw new NotFoundException();
      const active =
        current.expires <= new Date()
          ? await rotate(ctx, v.name, current.version, current.seconds)
          : current;
      const token = randomBytes(32).toString("base64url"),
        expires = new Date(Math.min(+active.expires, Date.now() + 60000));
      await ctx.database.native
        .collection<Lease>("secret_leases")
        .insertOne({
          ...target(ctx, v.name),
          actor: ctx.actor,
          _id: digest(token),
          version: active.version,
          expires,
        });
      return { token, expires };
    },
  ),
  redeem: operation(
    "secrets:read",
    "Consume an actor-bound lease",
    z.strictObject({ name: identifier, token: z.string().length(43) }),
    { name: "signing", token: "x".repeat(43) },
    async (ctx, v) =>
      inMutation(ctx.database, async () => {
        const session = mutationSession.getStore();
        const now = new Date();
        const lease = await ctx.database.native
          .collection<Lease>("secret_leases")
          .findOneAndUpdate(
            {
              ...target(ctx, v.name),
              actor: ctx.actor,
              _id: digest(v.token),
              used: { $exists: false },
              expires: { $gt: now },
            },
            { $set: { used: now } },
            { session },
          );
        if (!lease) throw new ForbiddenException();
        const row = await latest(ctx, v.name);
        if (
          !row ||
          row.version !== lease.version ||
          row.expires <= now ||
          !row.cipher.startsWith("ssenc1.")
        )
          throw new ForbiddenException();
        const plain = JSON.parse(openValue(tenantOfOwner(ctx.owner), row.cipher));
        if (plain.id !== row._id) throw new ForbiddenException();
        await ctx.database.native
          .collection("secret_access")
          .insertOne(
            { ...target(ctx, v.name), version: row.version, actor: ctx.actor, at: now },
            { session },
          );
        return { version: row.version, value: plain.value };
      }),
  ),
};
export const secrets = {
  history: operation(
    "admin:read",
    "Latest 50 versions without values",
    z.strictObject({ name: identifier }),
    { name: "signing" },
    async (ctx, v) =>
      versions(ctx)
        .find(target(ctx, v.name), { projection: { cipher: 0, _id: 0, owner: 0 } })
        .sort({ version: -1 })
        .limit(50)
        .toArray(),
  ),
  accesses: operation(
    "admin:read",
    "Recent successful redemptions",
    z.strictObject({ name: identifier }),
    { name: "signing" },
    async (ctx, v) =>
      ctx.database.native
        .collection("secret_access")
        .find(target(ctx, v.name), { projection: { _id: 0, owner: 0 } })
        .sort({ at: -1 })
        .limit(50)
        .toArray(),
  ),
  rotate: operation(
    "admin:write",
    "Generate a random replacement at the expected version",
    rotation,
    sample,
    change,
  ),
};
