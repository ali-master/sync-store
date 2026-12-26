import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ServiceUnavailableException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";

let client: S3Client | undefined;
function location(ctx: Context, name = "") {
  const Bucket = process.env.SYNC_STORAGE_BUCKET;
  if (!Bucket) throw new ServiceUnavailableException("Set SYNC_STORAGE_BUCKET on the API");
  const endpoint = process.env.SYNC_STORAGE_ENDPOINT || undefined;
  client ??= new S3Client({
    endpoint,
    forcePathStyle: Boolean(endpoint),
    region: process.env.AWS_REGION ?? "us-east-1",
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  const prefix = Buffer.from(ctx.owner).toString("base64url") + "/" + ctx.namespace + "/";
  return { client, target: { Bucket, Key: prefix + name }, prefix };
}
const file = z.strictObject({ name: identifier });
const upload = file.extend({ uploadId: z.string().min(1).max(2048) });
const sample = { name: "report.pdf" };
const part = upload.extend({ number: z.number().int().min(1).max(10000) });
const multipart = { ...sample, uploadId: "from-begin" };
const expiresIn = 300;
export const storage = {
  list: operation(
    "storage:read",
    "List up to 100 private object names and sizes.",
    z.strictObject({ cursor: z.string().max(4096).optional() }),
    {},
    async (ctx, i) => {
      const { client, target, prefix } = location(ctx);
      const result = await client.send(
        new ListObjectsV2Command({
          Bucket: target.Bucket,
          Prefix: prefix,
          MaxKeys: 100,
          ContinuationToken: i.cursor,
        }),
      );
      return {
        items:
          result.Contents?.map((item) => ({
            name: item.Key?.slice(prefix.length),
            size: item.Size,
          })) ?? [],
        cursor: result.NextContinuationToken,
      };
    },
  ),
  download: operation(
    "storage:read",
    "Create a five-minute signed GET URL.",
    file,
    sample,
    async (ctx, i) => {
      const { client, target } = location(ctx, i.name);
      return { url: await getSignedUrl(client, new GetObjectCommand(target), { expiresIn }) };
    },
  ),
  upload: operation(
    "storage:write",
    "Create a five-minute signed PUT URL for a private object.",
    file,
    sample,
    async (ctx, i) => {
      const { client, target } = location(ctx, i.name);
      return { url: await getSignedUrl(client, new PutObjectCommand(target), { expiresIn }) };
    },
  ),
  begin: operation("storage:write", "Start a multipart upload.", file, sample, async (ctx, i) => {
    const { client, target } = location(ctx, i.name);
    return { uploadId: (await client.send(new CreateMultipartUploadCommand(target))).UploadId };
  }),
  part: operation(
    "storage:write",
    "Sign a numbered upload part.",
    part,
    { ...multipart, number: 1 },
    async (ctx, i) => {
      const { client, target } = location(ctx, i.name);
      return {
        url: await getSignedUrl(
          client,
          new UploadPartCommand({ ...target, PartNumber: i.number, UploadId: i.uploadId }),
          { expiresIn },
        ),
      };
    },
  ),
  complete: operation(
    "storage:write",
    "Commit numbered parts with their returned ETags.",
    upload.extend({
      parts: z
        .array(z.strictObject({ number: part.shape.number, etag: z.string().min(1).max(256) }))
        .min(1)
        .max(10000),
    }),
    { ...multipart, parts: [{ number: 1, etag: "ETag" }] },
    async (ctx, i) => {
      const { client, target } = location(ctx, i.name);
      await client.send(
        new CompleteMultipartUploadCommand({
          ...target,
          UploadId: i.uploadId,
          MultipartUpload: { Parts: i.parts.map((p) => ({ ETag: p.etag, PartNumber: p.number })) },
        }),
      );
      return { saved: true };
    },
  ),
  abort: operation(
    "storage:write",
    "Abort an incomplete multipart upload.",
    upload,
    multipart,
    async (ctx, i) => {
      const { client, target } = location(ctx, i.name);
      await client.send(new AbortMultipartUploadCommand({ ...target, UploadId: i.uploadId }));
      return { aborted: true };
    },
  ),
  remove: operation("storage:write", "Delete one private object.", file, sample, async (ctx, i) => {
    const { client, target } = location(ctx, i.name);
    await client.send(new DeleteObjectCommand(target));
    return { removed: true };
  }),
};
