import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID, createHash } from "node:crypto";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { BSON } from "mongodb";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import {
  maxEncodedLength,
  openArchive,
  sealArchive,
  summary,
  type Archive,
} from "../project-backups/archive";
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
async function stage(ctx: Context, data: Archive) {
  if (ctx.project !== "default" || data.tenant !== ctx.tenant || data.project !== ctx.project)
    throw new ForbiddenException();
  const archive = sealArchive(data);
  const { id, partSize } = await ctx.backups.begin(scope(ctx), archive.length);
  for (let i = 0; i < archive.length; i += partSize)
    await ctx.backups.upload(scope(ctx), id, i / partSize, archive.slice(i, i + partSize));
  return ctx.backups.preview(scope(ctx), id);
}
function offsite(ctx: Context) {
  const Bucket = process.env.SYNC_BACKUP_BUCKET;
  if (!Bucket || Bucket === process.env.SYNC_STORAGE_BUCKET)
    throw new ServiceUnavailableException("Set a dedicated backup bucket");
  const endpoint = process.env.SYNC_BACKUP_ENDPOINT || undefined;
  const client = new S3Client({
    endpoint,
    forcePathStyle: Boolean(endpoint),
    region: process.env.SYNC_BACKUP_REGION ?? process.env.AWS_REGION,
  });
  const key = (digest: string) => ({
    Bucket,
    Key: createHash("sha256").update(ctx.owner).digest("hex") + "/" + digest,
  });
  return { client, key };
}
async function retrieve(ctx: Context, digest: string) {
  const { client, key } = offsite(ctx);
  try {
    const obj = await client.send(new GetObjectCommand(key(digest)), {
      abortSignal: AbortSignal.timeout(20000),
    });
    if (!obj.Body || !obj.ContentLength || obj.ContentLength > maxEncodedLength)
      throw new ForbiddenException("Invalid archive length");
    const text = await obj.Body.transformToString();
    if (createHash("sha256").update(text).digest("hex") !== digest)
      throw new ForbiddenException("Archive digest mismatch");
    const data = openArchive(text);
    if (data.tenant !== ctx.tenant || data.project !== ctx.project) throw new ForbiddenException();
    return data;
  } finally {
    client.destroy();
  }
}
export const backup = {
  offsite: operation(
    "admin:write",
    "Copy an encrypted recovery point to the configured backup bucket and verify it",
    input,
    sample,
    async (ctx, v) => {
      const text = sealArchive(await recover(ctx, v.id));
      const digest = createHash("sha256").update(text).digest("hex");
      const { client, key } = offsite(ctx);
      try {
        await client.send(
          new PutObjectCommand({
            ...key(digest),
            Body: text,
            ChecksumAlgorithm: "SHA256",
            IfNoneMatch: "*",
          }),
          { abortSignal: AbortSignal.timeout(20000) },
        );
      } finally {
        client.destroy();
      }
      const data = await retrieve(ctx, digest);
      return { digest, ...summary(data) };
    },
  ),
  drill: operation(
    "admin:write",
    "Verify a remote archive and stage an isolated restore preview",
    z.strictObject({ digest: z.string().regex(/^[a-f0-9]{64}$/) }),
    { digest: "0".repeat(64) },
    async (ctx, v) => {
      const start = performance.now();
      const data = await retrieve(ctx, v.digest);
      const preview = await stage(ctx, data);
      return {
        ...preview,
        stageMs: performance.now() - start,
        ageMs: Date.now() - data.createdAt.getTime(),
      };
    },
  ),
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
    input.extend({
      sourceNamespace: identifier.optional(),
      selection: z.enum(["all", "kv", "objects", "sync"]),
    }),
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
      if (v.sourceNamespace) {
        if (v.selection === "kv")
          data.kv = data.kv.filter((row) => row.namespace === v.sourceNamespace);
        else if (v.selection === "objects")
          data.objects = data.objects.filter((row) => row.namespace === v.sourceNamespace);
        else throw new ForbiddenException("Choose KV or objects for namespace recovery");
      }
      return stage(ctx, data);
    },
  ),
};
