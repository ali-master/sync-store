import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Db } from "mongodb";

export interface WrappedKey {
  keyArn: string;
  wrapped: string;
}
interface TenantKeys {
  active: string;
  keys: Record<string, WrappedKey>;
}
type Unwrap = (tenant: string, wrapped: WrappedKey) => Promise<Uint8Array>;
const prefix = "ssenc1.";
let rings = new Map<string, { active: string; keys: Map<string, Buffer> }>();

export function tenantOfOwner(owner: string): string {
  const [tenant] = JSON.parse(owner);
  return tenant ?? "default";
}

export function protectsTenant(tenant: string) {
  return rings.has(tenant);
}
export function needsValueRewrite(tenant: string, text: string) {
  const ring = rings.get(tenant);
  return Boolean(ring && !text.startsWith(prefix + ring.active + "."));
}

export function sealValue(tenant: string, text: string): string {
  const ring = rings.get(tenant);
  if (!ring) return text;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring.keys.get(ring.active)!, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(["sync-store", 1, tenant, ring.active])));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return (
    prefix +
    ring.active +
    "." +
    Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64url")
  );
}

export function openValue(tenant: string, text: string): string {
  if (!text.startsWith(prefix)) return text;
  const [version, body, ...extra] = text.slice(prefix.length).split(".");
  const key = rings.get(tenant)?.keys.get(version);
  if (!key || !body || extra.length) throw new Error("Unrecognized tenant value encryption key");
  const bytes = Buffer.from(body, "base64url");
  if (bytes.length < 28 || bytes.toString("base64url") !== body)
    throw new Error("Invalid encrypted value");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(JSON.stringify(["sync-store", 1, tenant, version])));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}

/** Decrypt only the string fields projected by a storage query. Missing/nullable fields retain their shape. */
export function openFields<T extends object>(tenant: string, row: T, fields: readonly string[]): T {
  const values = { ...row } as Record<string, unknown>;
  for (const field of fields) {
    const value = values[field];
    if (typeof value === "string") values[field] = openValue(tenant, value);
  }
  return values as T;
}

const token = /^[a-zA-Z0-9_-]{1,80}$/;

/** Unwrap all tenant keys before accepting traffic. A failed reload leaves the previous configuration active. */
export async function installValueKeys(config: Record<string, TenantKeys>, unwrap: Unwrap) {
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw new Error("Invalid value key configuration");
  const next: typeof rings = new Map();
  for (const [tenant, ring] of Object.entries(config)) {
    if (!token.test(tenant) || !ring?.keys || !Object.hasOwn(ring.keys, ring.active))
      throw new Error("Invalid tenant key ring");
    const keys = new Map<string, Buffer>();
    for (const [version, wrapped] of Object.entries(ring.keys)) {
      if (
        !token.test(version) ||
        typeof wrapped?.keyArn !== "string" ||
        !wrapped.keyArn ||
        typeof wrapped.wrapped !== "string" ||
        !wrapped.wrapped
      )
        throw new Error("Invalid wrapped tenant key");
      const bytes = await unwrap(tenant, wrapped);
      if (bytes.length !== 32) throw new Error("Tenant value key must contain 32 bytes");
      keys.set(version, Buffer.from(bytes));
      bytes.fill(0);
    }
    next.set(tenant, { active: ring.active, keys });
  }
  for (const old of rings.values()) for (const key of old.keys.values()) key.fill(0);
  rings = next;
}

export async function configureValueEncryption(db: Db, path = process.env.SYNC_VALUE_KEYS_FILE) {
  const policy = db.collection<{ _id: string; versions: string[] }>("tenant_value_key_versions");
  const existing = await policy.find({}).toArray();
  const config: Record<string, TenantKeys> = path ? JSON.parse(await readFile(path, "utf8")) : {};
  // Remember enabled tenants on the database so a replica cannot silently restart with protection disabled.
  for (const row of existing) {
    if (
      !Object.hasOwn(config, row._id) ||
      !row.versions.every((version) => Object.hasOwn(config[row._id].keys, version))
    )
      throw new Error(
        "Configured value keys are missing a previously registered tenant or version",
      );
  }
  if (!path) return;
  const { KMSClient, DecryptCommand } = await import("@aws-sdk/client-kms");
  const kms = new KMSClient({});
  try {
    await installValueKeys(config, async (tenant, key) => {
      const result = await kms.send(
        new DecryptCommand({
          KeyId: key.keyArn,
          CiphertextBlob: Buffer.from(key.wrapped, "base64"),
          EncryptionContext: { service: "sync-store", tenant },
        }),
      );
      if (!result.Plaintext) throw new Error("KMS returned no data key");
      return result.Plaintext;
    });
    for (const [tenant, ring] of Object.entries(config))
      await policy.updateOne(
        { _id: tenant },
        { $addToSet: { versions: { $each: Object.keys(ring.keys) } } },
        { upsert: true, writeConcern: { w: "majority" } },
      );
  } finally {
    kms.destroy();
  }
}
