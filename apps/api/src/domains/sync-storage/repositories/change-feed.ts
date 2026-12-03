import { BadRequestException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { ClientSession, Db } from "mongodb";
import { openValue } from "../../../modules/db/value-cipher";
import {
  defaultPolicy,
  permits,
  storageTenant,
  type AccessPolicy,
} from "../services/access-policy";

interface FeedHead {
  _id: string;
  epoch: string;
  sequence: number;
}
interface Change {
  bytes?: number;
  _id: string;
  feedUser: string;
  sequence: number;
  key: string;
  expiresAt: Date;
}
interface Revision {
  _id: string;
  recordId: string;
  userId: string;
  key: string;
  version: number;
  value: string;
  metadata: string | null;
  lastModified: Date;
  isDeleted: boolean;
  expiresAt: Date;
}
interface KeyReadScope {
  id?: string;
  allowedKeyPatterns?: string | null;
  blockedKeyPatterns?: string | null;
}

export function feedReader(
  userId: string,
  access: AccessPolicy = defaultPolicy,
  record: KeyReadScope = {},
) {
  const wildcards = (raw?: string | null) =>
    (JSON.parse(raw || "[]") as string[]).map(
      (pattern) =>
        new RegExp(
          "^" +
            pattern
              .split("*")
              .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
              .join(".*") +
            "$",
          "i",
        ),
    );
  const allowed = wildcards(record.allowedKeyPatterns);
  const blocked = wildcards(record.blockedKeyPatterns);
  return {
    scope: createHash("sha256")
      .update(
        JSON.stringify([
          userId,
          record.id,
          access.readPrefixes,
          record.allowedKeyPatterns,
          record.blockedKeyPatterns,
        ]),
      )
      .digest("base64url"),
    permits: (key: string) =>
      permits(access, key, true) &&
      (!allowed.length || allowed.some((re) => re.test(key))) &&
      !blocked.some((re) => re.test(key)),
  };
}

export async function ensureFeedIndex(db: Db) {
  await db.collection("storage_change_events").createIndex(
    { feedUser: 1, sequence: 1 },
    {
      unique: true,
      partialFilterExpression: { feedUser: { $exists: true } },
      name: "sync_feed_pages",
    },
  );
}

/** A per-owner write conflict serializes sequence allocation in commit order, even across replicas. */
export async function advanceFeed(db: Db, userId: string, session?: ClientSession) {
  if (!session) throw new Error("Change sequence requires a storage transaction");
  const head = await db
    .collection<FeedHead>("sync_feed_heads")
    .findOneAndUpdate(
      { _id: userId },
      { $inc: { sequence: 1 }, $setOnInsert: { epoch: randomUUID() } },
      { upsert: true, returnDocument: "after", session },
    );
  if (!head) throw new Error("Missing feed head");
  return head.sequence;
}

function cursor(scope: string, epoch: string, after: number, until: number) {
  return Buffer.from(JSON.stringify([scope, epoch, after, until])).toString("base64url");
}

const majority = {
  readConcern: { level: "majority" as const },
  readPreference: "primary" as const,
};

export async function checkpoint(db: Db, userId: string, scope: string, session?: ClientSession) {
  const head = await db
    .collection<FeedHead>("sync_feed_heads")
    .findOne({ _id: userId }, session ? { session } : majority);
  return cursor(scope, head?.epoch ?? "", head?.sequence ?? 0, 0);
}

/** Return at most fifty retained revisions up to a fixed high-water mark, including tombstones. */
export async function readChanges(
  db: Db,
  userId: string,
  reader: ReturnType<typeof feedReader>,
  token: unknown,
) {
  let parsed: unknown;
  try {
    if (typeof token !== "string" || token.length > 512) throw new Error();
    parsed = JSON.parse(Buffer.from(token, "base64url").toString());
  } catch {
    throw new BadRequestException("Invalid change cursor");
  }
  if (!Array.isArray(parsed) || parsed.length !== 4)
    throw new BadRequestException("Invalid change cursor");
  const [scope, epoch, after, until] = parsed;
  if (
    typeof scope !== "string" ||
    typeof epoch !== "string" ||
    !Number.isSafeInteger(after) ||
    after < 0 ||
    !Number.isSafeInteger(until) ||
    until < 0 ||
    (until !== 0 && until < after)
  )
    throw new BadRequestException("Invalid change cursor");
  const head = await db.collection<FeedHead>("sync_feed_heads").findOne({ _id: userId }, majority);
  const current = head?.sequence ?? 0,
    bound = until || current;
  if (
    scope !== reader.scope ||
    (epoch !== (head?.epoch ?? "") && !(epoch === "" && after === 0)) ||
    after > current ||
    bound > current
  )
    return { reset: true as const };
  const page = await db
    .collection<Change>("storage_change_events")
    .find(
      {
        feedUser: userId,
        sequence: { $gt: after, $lte: bound },
        expiresAt: { $gt: new Date() },
      },
      { ...majority, projection: { _id: 1, sequence: 1, key: 1, bytes: 1 } },
    )
    .sort({ sequence: 1 })
    .limit(50)
    .toArray();
  if (
    page.length !== Math.min(50, bound - after) ||
    page.some((row, i) => row.sequence !== after + i + 1)
  )
    return { reset: true as const };
  // The write path already records the UTF-8 value size. Limit hydration and response bytes
  // for large values; a single permitted revision always makes forward progress.
  let pageBytes = 0;
  let consumed = 0;
  for (const row of page) {
    const bytes = reader.permits(row.key) ? (row.bytes ?? 0) : 0;
    if (consumed && pageBytes + bytes > 2 * 1024 * 1024) break;
    pageBytes += bytes;
    consumed++;
  }
  const permitted = page.slice(0, consumed).filter((row) => reader.permits(row.key));
  const revisions = permitted.length
    ? await db
        .collection<Revision>("storage_history")
        .find(
          {
            _id: { $in: permitted.map((row) => row._id) },
            userId,
            expiresAt: { $gt: new Date() },
          },
          majority,
        )
        .toArray()
    : [];
  if (revisions.length !== permitted.length) return { reset: true as const };
  const byId = new Map(revisions.map((row) => [row._id, row]));
  const tenant = storageTenant(userId);
  const changes = permitted.map(({ _id }) => {
    const row = byId.get(_id)!;
    return {
      key: row.key,
      recordId: row.recordId,
      version: row.version,
      timestamp: +row.lastModified,
      source: "remote" as const,
      type: row.isDeleted ? ("remove" as const) : ("sync" as const),
      ...(row.isDeleted
        ? {}
        : {
            value: JSON.parse(openValue(tenant, row.value)),
            metadata: row.metadata ? JSON.parse(openValue(tenant, row.metadata)) : undefined,
          }),
    };
  });
  const next = after + consumed;
  return {
    reset: false as const,
    changes,
    cursor: cursor(reader.scope, head?.epoch ?? "", next, next < bound ? bound : 0),
    hasMore: next < bound,
  };
}
