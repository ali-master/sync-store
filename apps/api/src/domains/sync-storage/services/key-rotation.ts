import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "mongodb";
import {
  clientSessionSigningKey,
  readClientSession,
  verifyClientSession,
  validSessionMac,
} from "./client-session";
import { inMutation, mutationSession } from "../repositories/mutation-context";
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
  metadata?: string;
  updatedAt?: Date;
}

export const credentialHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const keys = (db: Db) => db.collection<NativeKey>("api_keys");

interface Rotation {
  _id: string;
  currentHash: string;
  activatedAt: Date;
  currentLastUsedAt: Date | null;
  previous?: PreviousKey;
}
const rotations = (db: Db) => db.collection<Rotation>("api_key_rotations");
export function ensureRotationIndex(db: Db) {
  return rotations(db).createIndex(
    { "previous.hash": 1 },
    { unique: true, partialFilterExpression: { "previous.hash": { $type: "string" } } },
  );
}

function isAdministrator(record: Pick<NativeKey, "_id" | "scopes">) {
  const scopes = JSON.parse(record.scopes || "[]");
  return (
    record._id === "sync-store-bootstrap-admin" || scopes.includes("admin") || scopes.includes("*")
  );
}

async function managedKey(db: Db, id: string, tenant: string | null) {
  const key = await keys(db).findOne(
    { _id: id, ...(tenant ? { tenantId: tenant } : {}) },
    { session: mutationSession.getStore() },
  );
  if (!key) throw new NotFoundException("Key not found");
  return key;
}

export async function rotationStatus(db: Db, id: string, tenant: string | null) {
  const key = await managedKey(db, id, tenant);
  const state = await rotations(db).findOne({ _id: id, currentHash: credentialHash(key.key) });
  const previous = state?.previous;
  return {
    allowOverlap: !isAdministrator(key),
    activatedAt: state?.activatedAt ?? null,
    currentLastUsedAt: state ? (state.currentLastUsedAt ?? null) : (key.lastUsedAt ?? null),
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
  database: Database,
  id: string,
  tenant: string | null,
  seconds: unknown = 0,
) {
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0 || seconds > 604800)
    throw new BadRequestException("Grace period must be an integer from 0 to 604800 seconds");
  const db = database.native;
  const initial = await managedKey(db, id, tenant);
  const key = (isAdministrator(initial) ? "ss_admin_" : "ss_") + randomBytes(32).toString("hex");
  return inMutation(database, async () => {
    const session = mutationSession.getStore();
    const old = await managedKey(db, id, tenant);
    if (old.key !== initial.key) throw new ConflictException("Key changed during rotation");
    if (seconds && isAdministrator(old))
      throw new BadRequestException("Administrator keys require immediate rotation");
    const now = new Date();
    const state = await rotations(db).findOne({ _id: id }, { session });
    if (seconds && state?.previous && state.previous.expiresAt > now)
      throw new ConflictException("End the current overlap before starting another");
    const expiresAt = new Date(now.getTime() + seconds * 1000);
    const previous = seconds
      ? {
          hash: credentialHash(old.key),
          sessionKey: clientSessionSigningKey(old.key).toString("hex"),
          legacyMac: Buffer.byteLength(old.key) > 64,
          expiresAt,
          lastUsedAt: state ? state.currentLastUsedAt : (old.lastUsedAt ?? null),
        }
      : undefined;
    const metadata = JSON.stringify({
      ...JSON.parse(old.metadata || "{}"),
      tracksKeyRotation: true,
    });
    await keys(db).updateOne(
      { _id: id, key: old.key },
      { $set: { key, metadata, updatedAt: now } },
      { session },
    );
    await rotations(db).replaceOne(
      { _id: id },
      {
        currentHash: credentialHash(key),
        activatedAt: now,
        currentLastUsedAt: null,
        ...(previous ? { previous } : {}),
      },
      { upsert: true, session },
    );
    return { key, previousExpiresAt: seconds ? expiresAt : null };
  });
}

export async function revokePreviousCredential(db: Db, id: string, tenant: string | null) {
  const key = await managedKey(db, id, tenant);
  const result = await rotations(db).updateOne(
    { _id: id, currentHash: credentialHash(key.key), "previous.hash": { $exists: true } },
    { $unset: { previous: "" } },
    { writeConcern: { w: "majority" } },
  );
  return { revoked: !!result.modifiedCount };
}

export async function previousCredential(db: Db, match: { id: string } | { hash: string }) {
  const selector = "id" in match ? { _id: match.id } : { "previous.hash": match.hash };
  const slot = await rotations(db).findOne({
    ...selector,
    "previous.expiresAt": { $gt: new Date() },
  });
  if (!slot?.previous) return null;
  const row = await keys(db).findOne({ _id: slot._id }, { projection: { key: 1, scopes: 1 } });
  return row && !isAdministrator(row) && credentialHash(row.key) === slot.currentHash
    ? { id: row._id, current: row.key, ...slot.previous }
    : null;
}

export async function recordSlotUsage(db: Db, id: string, current: string, previous?: string) {
  const match = previous
    ? { "previous.hash": previous, "previous.expiresAt": { $gt: new Date() } }
    : {};
  const field = previous ? "previous.lastUsedAt" : "currentLastUsedAt";
  const updated = await rotations(db).updateOne(
    { _id: id, currentHash: credentialHash(current), ...match },
    { $currentDate: { [field]: true } },
    { session: mutationSession.getStore() },
  );
  if (!updated.matchedCount) throw new UnauthorizedException("Credential changed during request");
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
