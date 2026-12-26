import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import * as z from "zod";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { operation, type Context } from "./operation";

type Head = { _id: string; seq: number; digest: string };
type Entry = Head & { owner: string; previous: string; event: string; signature: string };
const log = (ctx: Context) => ctx.database.native.collection<Entry>("audit_ledger");
const heads = (ctx: Context) => ctx.database.native.collection<Head>("audit_heads");
const digest = (v: string) => createHash("sha256").update(v).digest("hex");
const key = process.env.AUDIT_SIGNING_KEY
  ? createPrivateKey(process.env.AUDIT_SIGNING_KEY)
  : undefined;
if (key && key.asymmetricKeyType !== "ed25519") throw new Error("Expected an Ed25519 signing key");
export const signing = !!key;

export async function appendAudit(
  ctx: Context,
  operation: string,
  outcome: string,
  request: string,
) {
  if (!key) throw new ServiceUnavailableException("Set AUDIT_SIGNING_KEY");
  const event = JSON.stringify({
    owner: ctx.owner,
    namespace: ctx.namespace,
    actor: ctx.actor,
    operator: ctx.operator,
    via: ctx.via,
    operation,
    outcome,
    request,
    at: new Date(),
  });
  return inMutation(ctx.database, async () => {
    const session = mutationSession.getStore();
    const head = await heads(ctx).findOne({ _id: ctx.owner }, { session });
    const seq = (head?.seq ?? 0) + 1,
      previous = head?.digest ?? "";
    const hash = digest(JSON.stringify([previous, seq, event]));
    const signature = sign(null, Buffer.from(hash), key).toString("base64");
    await heads(ctx).replaceOne(
      { _id: ctx.owner },
      { seq, digest: hash },
      { upsert: true, session },
    );
    await log(ctx).insertOne(
      {
        _id: JSON.stringify([ctx.owner, seq]),
        owner: ctx.owner,
        seq,
        previous,
        digest: hash,
        event,
        signature,
      },
      { session },
    );
    return { seq, digest: hash };
  });
}
const page = z.strictObject({ after: z.int().nonnegative() });
async function segment(ctx: Context, after: number) {
  if (!key) throw new ServiceUnavailableException("Set AUDIT_SIGNING_KEY");
  const pub = createPublicKey(key);
  const head = await heads(ctx).findOne({ _id: ctx.owner });
  const max = head?.seq ?? 0;
  if (after > max) throw new BadRequestException("Cursor beyond current head");
  const entries = await log(ctx)
    .find({ owner: ctx.owner, seq: { $gt: after, $lte: max } }, { projection: { _id: 0 } })
    .sort({ seq: 1 })
    .limit(100)
    .toArray();
  let previous = after
    ? (await log(ctx).findOne({ _id: JSON.stringify([ctx.owner, after]) }))?.digest
    : "";
  let seq = after;
  for (const row of entries) {
    if (
      row.seq !== ++seq ||
      row.previous !== previous ||
      digest(JSON.stringify([row.previous, row.seq, row.event])) !== row.digest ||
      !verify(null, Buffer.from(row.digest), pub, Buffer.from(row.signature, "base64")) ||
      JSON.parse(row.event).owner !== ctx.owner
    )
      throw new BadRequestException("Invalid signed chain");
    previous = row.digest;
  }
  if (seq !== Math.min(max, after + 100) || (seq === max && previous !== (head?.digest ?? "")))
    throw new BadRequestException("Incomplete chain");
  return { entries, next: seq, more: seq < max, digest: previous };
}
export const audit = {
  verify: operation(
    "admin:read",
    "Verify and export up to 100 signed events",
    page,
    { after: 0 },
    async (ctx, v) => segment(ctx, v.after),
  ),
  archive: operation(
    "admin:write",
    "Archive a verified page to a configured S3 Object Lock bucket",
    page,
    { after: 0 },
    async (ctx, v) => {
      const Bucket = process.env.AUDIT_ARCHIVE_BUCKET;
      if (!Bucket) throw new ServiceUnavailableException("Configure the audit archive");
      const days = Number(process.env.AUDIT_RETENTION_DAYS);
      if (!Number.isSafeInteger(days) || days < 1 || days > 3650)
        throw new ServiceUnavailableException("Set AUDIT_RETENTION_DAYS between 1 and 3650");
      const data = await segment(ctx, v.after);
      if (!data.entries.length) throw new BadRequestException("Empty segment");
      const Key = digest(ctx.owner) + "/" + v.after + "-" + data.next + "-" + data.digest + ".json";
      const endpoint = process.env.AUDIT_ARCHIVE_ENDPOINT || undefined;
      const s3 = new S3Client({ endpoint, forcePathStyle: Boolean(endpoint) });
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket,
            Key,
            Body: JSON.stringify(data),
            ContentType: "application/json",
            IfNoneMatch: "*",
            ChecksumAlgorithm: "SHA256",
            ObjectLockMode: "COMPLIANCE",
            ObjectLockRetainUntilDate: new Date(Date.now() + days * 86400000),
          }),
        );
      } finally {
        s3.destroy();
      }
      return { key: Key, next: data.next };
    },
  ),
};
