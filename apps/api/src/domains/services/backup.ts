import { randomUUID, createHash } from "node:crypto";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { BSON } from "mongodb";
import * as z from "zod";
import { operation, type Context } from "./operation";
import { openArchive, sealArchive, summary, type Archive } from "../project-backups/archive";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";

const kinds = ["sync", "branches", "kv", "objects"] as const;
type Kind = (typeof kinds)[number];
type Manifest = { _id: string; owner: string; parts: Record<Kind, string>; at: Date };
const manifests = (ctx: Context) => ctx.database.native.collection<Manifest>("backup_manifests");
const chunks = (ctx: Context) =>
  ctx.database.native.collection<{ _id: string; archive: string }>("backup_parts");
const scope = (ctx: Context) => ({ actor: ctx.actor, tenant: ctx.tenant });
const fingerprint = (ctx: Context, kind: Kind, part: Archive[Kind]) =>
  createHash("sha256")
    .update(ctx.owner)
    .update(kind)
    .update(BSON.serialize({ part }))
    .digest("hex");
async function recover(ctx: Context, id: string) {
  const row = await manifests(ctx).findOne({ _id: id, owner: ctx.owner });
  if (!row) throw new NotFoundException();
  const data: Archive = {
    tenant: ctx.tenant,
    project: ctx.project,
    createdAt: row.at,
    sync: [],
    branches: [],
    kv: [],
    objects: [],
  };
  for (const kind of kinds) {
    const part = await chunks(ctx).findOne({ _id: row.parts[kind] });
    if (!part) throw new NotFoundException();
    const fragment = openArchive(part.archive);
    if (
      fragment.tenant !== ctx.tenant ||
      fragment.project !== ctx.project ||
      fingerprint(ctx, kind, fragment[kind]) !== part._id
    )
      throw new ForbiddenException();
    data[kind] = fragment[kind];
  }
  return data;
}
const input = z.strictObject({ id: z.uuid() });
const sample = { id: "00000000-0000-4000-8000-000000000000" };
export const backup = {
  capture: operation(
    "admin:write",
    "Capture encrypted sections and reuse unchanged sections",
    z.strictObject({}),
    {},
    async (ctx) => {
      const { archive } = await ctx.backups.export(scope(ctx), ctx.project);
      const data = openArchive(archive),
        id = randomUUID(),
        parts = {} as Manifest["parts"];
      await inMutation(ctx.database, async () => {
        const session = mutationSession.getStore();
        for (const kind of kinds) {
          const hash = fingerprint(ctx, kind, data[kind]);
          parts[kind] = hash;
          if (!(await chunks(ctx).findOne({ _id: hash }, { projection: { _id: 1 }, session }))) {
            const value = sealArchive({
              ...data,
              sync: [],
              branches: [],
              kv: [],
              objects: [],
              [kind]: data[kind],
            });
            await chunks(ctx).insertOne({ _id: hash, archive: value }, { session });
          }
        }
        await manifests(ctx).insertOne(
          { _id: id, owner: ctx.owner, at: data.createdAt, parts },
          { session },
        );
      });
      return { id, ...summary(await recover(ctx, id)) };
    },
  ),
  history: operation(
    "admin:read",
    "Review recent recovery points",
    z.strictObject({}),
    {},
    async (ctx) =>
      manifests(ctx)
        .find({ owner: ctx.owner }, { projection: { _id: 1, at: 1 } })
        .sort({ at: -1 })
        .limit(50)
        .toArray(),
  ),
  verify: operation(
    "admin:read",
    "Decrypt all sections and check their digests",
    input,
    sample,
    async (ctx, v) => {
      const start = performance.now(),
        data = await recover(ctx, v.id);
      return {
        ...summary(data),
        verificationMs: performance.now() - start,
        ageMs: Date.now() - data.createdAt.getTime(),
      };
    },
  ),
  stage: operation(
    "admin:write",
    "Stage a verified selection for isolated recovery",
    input.extend({ selection: z.enum(["all", "kv", "objects", "sync"]) }),
    { ...sample, selection: "all" },
    async (ctx, v) => {
      if (ctx.project !== "default")
        throw new ForbiddenException("Tenant recovery access required");
      const data = await recover(ctx, v.id);
      for (const kind of kinds)
        if (
          v.selection !== "all" &&
          kind !== v.selection &&
          !(v.selection === "sync" && kind === "branches")
        )
          data[kind] = [];
      const archive = sealArchive(data);
      const { id, partSize } = await ctx.backups.begin(scope(ctx), archive.length);
      for (let i = 0; i < archive.length; i += partSize)
        await ctx.backups.upload(scope(ctx), id, i / partSize, archive.slice(i, i + partSize));
      return ctx.backups.preview(scope(ctx), id);
    },
  ),
};
