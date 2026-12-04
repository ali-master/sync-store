import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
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
  const parts: unknown = JSON.parse(owner);
  if (
    !Array.isArray(parts) ||
    parts.length !== 2 ||
    !(parts[0] === null || (typeof parts[0] === "string" && token.test(parts[0]))) ||
    typeof parts[1] !== "string" ||
    !parts[1]
  )
    throw new Error("Invalid backend storage owner");
  return parts[0] ?? "default";
}

export function protectsTenant(tenant: string) {
  return rings.has(tenant);
}
export function needsValueRewrite(tenant: string, text: string) {
  const ring = rings.get(tenant);
  if (!ring) return false;
  if (!text.startsWith(prefix + ring.active + ".")) return true;
  openValue(tenant, text);
  return false;
}

/** Preserve already protected payloads when copying stored records into history or delivering a tombstone. */
export function protectedCopy(tenant: string, value: string): string {
  return needsValueRewrite(tenant, value) ? sealValue(tenant, openValue(tenant, value)) : value;
}

/** Preserve content-addressed deduplication without exposing a dictionary of plaintext values. */
export function valueDigest(tenant: string, content: string): string {
  const ring = rings.get(tenant);
  if (!ring) return createHash("sha256").update(content).digest("hex");
  const subkey = createHmac("sha256", ring.keys.get(ring.active)!)
    .update("sync-store-version-blob-v1")
    .digest();
  return createHmac("sha256", subkey).update(content).digest("hex");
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
type Commitments = Map<string, Record<string, string>>;
export async function installValueKeys(
  config: Record<string, TenantKeys>,
  unwrap: Unwrap,
  verify?: (commitments: Commitments) => Promise<void>,
) {
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw new Error("Invalid value key configuration");
  const next: typeof rings = new Map();
  for (const [tenant, ring] of Object.entries(config)) {
    if (
      !token.test(tenant) ||
      !ring?.keys ||
      typeof ring.keys !== "object" ||
      Array.isArray(ring.keys) ||
      typeof ring.active !== "string" ||
      !token.test(ring.active) ||
      !Object.hasOwn(ring.keys, ring.active)
    )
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
  if (verify) {
    const commitments: Commitments = new Map();
    for (const [tenant, ring] of next) {
      commitments.set(
        tenant,
        Object.fromEntries(
          Array.from(ring.keys, ([version, key]) => [
            version,
            createHash("sha256").update("sync-store-data-key-v1").update(key).digest("base64"),
          ]),
        ),
      );
    }
    await verify(commitments);
  }
  for (const old of rings.values()) for (const key of old.keys.values()) key.fill(0);
  rings = next;
}

export async function configureValueEncryption(
  db: Db,
  path = process.env.SYNC_VALUE_KEYS_FILE,
  { register = true }: { register?: boolean } = {},
) {
  const policy = db.collection<{
    _id: string;
    versions?: string[];
    commitments?: Record<string, string>;
    generation?: number;
  }>("tenant_value_key_versions");
  const marker = "$registration";
  if (!path) {
    if (await policy.findOne({ _id: { $ne: marker } }, { projection: { _id: 1 } }))
      throw new Error(
        "Configured value keys are missing a previously registered tenant or version",
      );
    return;
  }
  const config: Record<string, TenantKeys> = JSON.parse(await readFile(path, "utf8"));
  const { KMSClient, DecryptCommand } = await import("@aws-sdk/client-kms");
  const kms = new KMSClient({});
  try {
    await installValueKeys(
      config,
      async (tenant, key) => {
        const result = await kms.send(
          new DecryptCommand({
            KeyId: key.keyArn,
            CiphertextBlob: Buffer.from(key.wrapped, "base64"),
            EncryptionContext: { service: "sync-store", tenant },
          }),
        );
        if (!result.Plaintext) throw new Error("KMS returned no data key");
        return result.Plaintext;
      },
      async (commitments) => {
        await db.client.withSession((session) =>
          session.withTransaction(
            async () => {
              // Serialize concurrent replica registration, including first startup for disjoint tenant lists.
              if (register)
                await policy.updateOne(
                  { _id: marker },
                  { $inc: { generation: 1 } },
                  { upsert: true, session },
                );
              for await (const row of policy.find({ _id: { $ne: marker } }, { session })) {
                const supplied = commitments.get(row._id);
                if (!supplied || !row.versions?.every((id) => Object.hasOwn(supplied, id)))
                  throw new Error(
                    "Configured value keys are missing a previously registered tenant or version",
                  );
                for (const [id, digest] of Object.entries(row.commitments ?? {}))
                  if (supplied[id] !== digest)
                    throw new Error(
                      "KMS returned different material for a registered tenant key version",
                    );
              }
              if (!register) return;
              for (const [tenant, digests] of commitments)
                await policy.updateOne(
                  { _id: tenant },
                  { $set: { versions: Object.keys(digests), commitments: digests } },
                  { upsert: true, session },
                );
            },
            { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
          ),
        );
      },
    );
  } finally {
    kms.destroy();
  }
}
