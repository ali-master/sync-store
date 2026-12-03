import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "mongodb";
import {
  clientSessionSigningKey,
  readClientSession,
  verifyClientSession,
  validSessionMac,
} from "./client-session";
import type { Database } from "../../../modules/db";

interface PreviousKey {
  hash: string;
  sessionKey: string;
  legacyMac: boolean;
  expiresAt: Date;
  lastUsedAt: Date | null;
}

interface NativeKey {
  _id: string;
  tenantId?: string | null;
  key: string;
  scopes?: string;
  lastUsedAt?: Date | null;
  keyCurrentLastUsedAt?: Date | null;
  updatedAt?: Date;
  keyRotation?: { activatedAt: Date; previous?: PreviousKey };
}

export const credentialHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const keys = (db: Db) => db.collection<NativeKey>("api_keys");

export function ensureRotationIndex(db: Db) {
  return keys(db).createIndex(
    { "keyRotation.previous.hash": 1 },
    { unique: true, partialFilterExpression: { "keyRotation.previous.hash": { $type: "string" } } },
  );
}

function isAdministrator(record: Pick<NativeKey, "_id" | "scopes">) {
  const scopes = JSON.parse(record.scopes || "[]");
  return (
    record._id === "sync-store-bootstrap-admin" || scopes.includes("admin") || scopes.includes("*")
  );
}

async function managedKey(db: Db, id: string, tenant: string | null) {
  const key = await keys(db).findOne({ _id: id, ...(tenant ? { tenantId: tenant } : {}) });
  if (!key) throw new NotFoundException("Key not found");
  return key;
}

export async function rotationStatus(db: Db, id: string, tenant: string | null) {
  const key = await managedKey(db, id, tenant);
  const state = key.keyRotation;
  const previous = state?.previous;
  return {
    allowOverlap: !isAdministrator(key),
    activatedAt: state?.activatedAt ?? null,
    currentLastUsedAt: state ? (key.keyCurrentLastUsedAt ?? null) : (key.lastUsedAt ?? null),
    previous: previous
      ? {
          expiresAt: previous.expiresAt,
          lastUsedAt: previous.lastUsedAt,
          active: previous.expiresAt.getTime() > Date.now(),
        }
      : null,
  };
}

export async function rotateCredential(
  db: Db,
  id: string,
  tenant: string | null,
  seconds: unknown = 0,
) {
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0 || seconds > 604800)
    throw new BadRequestException("Grace period must be an integer from 0 to 604800 seconds");
  const old = await managedKey(db, id, tenant);
  if (seconds && isAdministrator(old))
    throw new BadRequestException("Administrator keys require immediate rotation");
  const now = new Date();
  const prior = old.keyRotation?.previous;
  if (seconds && prior && prior.expiresAt > now)
    throw new ConflictException("End the current overlap before starting another");
  const key = (isAdministrator(old) ? "ss_admin_" : "ss_") + randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + seconds * 1000);
  // One update swaps the credential and its retiring slot on all replicas. Keep usage observed up to the swap.
  const result = await keys(db).updateOne(
    { _id: id, key: old.key, ...(tenant ? { tenantId: tenant } : {}) },
    [
      {
        $set: {
          key,
          updatedAt: "$$NOW",
          keyCurrentLastUsedAt: null,
          keyRotation: {
            activatedAt: "$$NOW",
            ...(seconds
              ? {
                  previous: {
                    hash: credentialHash(old.key),
                    sessionKey: clientSessionSigningKey(old.key).toString("hex"),
                    legacyMac: Buffer.byteLength(old.key) > 64,
                    expiresAt,
                    lastUsedAt: {
                      $cond: [
                        { $eq: [{ $type: "$keyRotation" }, "object"] },
                        { $ifNull: ["$keyCurrentLastUsedAt", null] },
                        { $ifNull: ["$lastUsedAt", null] },
                      ],
                    },
                  },
                }
              : {}),
          },
        },
      },
    ],
    { writeConcern: { w: "majority" } },
  );
  if (result.matchedCount !== 1) throw new ConflictException("Key changed during rotation");
  return { key, previousExpiresAt: seconds ? expiresAt : null };
}

export async function revokePreviousCredential(db: Db, id: string, tenant: string | null) {
  const key = await managedKey(db, id, tenant);
  const previous = key.keyRotation?.previous;
  if (!previous) return { revoked: false };
  const changed = await keys(db).updateOne(
    {
      _id: id,
      key: key.key,
      "keyRotation.previous.hash": previous.hash,
      ...(tenant ? { tenantId: tenant } : {}),
    },
    { $unset: { "keyRotation.previous": "" } },
    { writeConcern: { w: "majority" } },
  );
  if (!changed.matchedCount) throw new ConflictException("Key changed before revocation");
  return { revoked: true };
}

/** Retrieve only a currently admitted slot. Expiry is enforced inline on every lookup. */
export async function previousCredential(db: Db, match: { id: string } | { hash: string }) {
  const selector = "id" in match ? { _id: match.id } : { "keyRotation.previous.hash": match.hash };
  const row = await keys(db).findOne(
    { ...selector, "keyRotation.previous.expiresAt": { $gt: new Date() } },
    { projection: { scopes: 1, key: 1, "keyRotation.previous": 1 } },
  );
  const previous = row?.keyRotation?.previous;
  return row && previous && !isAdministrator(row)
    ? { id: row._id, current: row.key, ...previous }
    : null;
}

/** Sessions and direct requests use the same parent policy, usage counters and credential slots. */
export async function resolveCredential(database: Database, supplied: string) {
  const session = supplied.startsWith("ss_session.") ? readClientSession(supplied) : null;
  let record = await database.orm.api_keys
    .where(session ? { id: session.keyId } : { key: supplied })
    .first();
  let previous: Awaited<ReturnType<typeof previousCredential>> = null;
  if (session && record) {
    try {
      verifyClientSession(supplied, record.key);
    } catch (error) {
      if (session.expiresAt <= Date.now()) throw error;
      previous = await previousCredential(database.native, { id: record.id });
      if (
        !previous ||
        previous.current !== record.key ||
        !(
          validSessionMac(supplied, Buffer.from(previous.sessionKey, "hex")) ||
          (previous.legacyMac && validSessionMac(supplied, Buffer.from(previous.hash, "hex")))
        )
      )
        throw error;
    }
  } else if (!record && !session) {
    previous = await previousCredential(database.native, { hash: credentialHash(supplied) });
    if (previous)
      record = await database.orm.api_keys
        .where({ id: previous.id, key: previous.current })
        .first();
  }
  return { record, session, previous };
}
