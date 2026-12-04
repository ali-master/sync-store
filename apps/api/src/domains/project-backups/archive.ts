import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { BSON, type Document } from "mongodb";

export const archiveLimit = 8 * 1024 * 1024;
export const rowLimit = 4096;
export const uploadPartSize = 512 * 1024;
export const maxEncodedLength = Math.ceil((archiveLimit + 32) / 3) * 4 + 8;
const magic = Buffer.from("SSPB1");
export type Archive = {
  tenant: string | null;
  project: string;
  createdAt: Date;
  sync: Document[];
  branches: Document[];
  kv: Document[];
  objects: Document[];
};

function archiveKey() {
  const secret = process.env.PROJECT_BACKUP_SECRET || process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32)
    throw new ServiceUnavailableException(
      "Set PROJECT_BACKUP_SECRET to at least 32 bytes on all replicas",
    );
  return Buffer.from(hkdfSync("sha256", secret, "", "sync-store-project-archive-v1", 32));
}

export function sealArchive(archive: Archive) {
  const raw = BSON.serialize(archive);
  if (raw.length > archiveLimit)
    throw new PayloadTooLargeException("Project archive exceeds 8 MiB");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", archiveKey(), nonce);
  cipher.setAAD(magic);
  const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
  return Buffer.concat([magic, nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function openArchive(encoded: string): Archive {
  const key = archiveKey();
  try {
    if (!encoded || encoded.length > maxEncodedLength || !/^[A-Za-z0-9_-]+$/.test(encoded))
      throw new Error();
    const data = Buffer.from(encoded, "base64url");
    if (
      data.toString("base64url") !== encoded ||
      !data.subarray(0, magic.length).equals(magic) ||
      data.length < 34 ||
      data.length > archiveLimit + 33
    )
      throw new Error();
    const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(5, 17));
    cipher.setAAD(magic);
    cipher.setAuthTag(data.subarray(17, 33));
    const raw = Buffer.concat([cipher.update(data.subarray(33)), cipher.final()]);
    return BSON.deserialize(raw, { promoteLongs: false }) as Archive;
  } catch {
    throw new BadRequestException("Invalid archive or incorrect backup secret");
  }
}

export function summary(data: Archive) {
  return {
    tenantId: data.tenant,
    projectId: data.project,
    capturedAt: data.createdAt,
    sync: data.sync.length,
    deletedSync: data.sync.filter((r) => r.isDeleted).length,
    branches: data.branches.length,
    kv: data.kv.length,
    objects: data.objects.length,
    deletedObjects: data.objects.filter((r) => !r.exists).length,
  };
}
