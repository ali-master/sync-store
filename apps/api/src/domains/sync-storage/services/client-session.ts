import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { UnauthorizedException } from "@nestjs/common";
import { metrics } from "../../metrics/metrics.service";

export interface ClientSession {
  keyId: string;
  userId: string;
  branch: string;
  expiresAt: number;
}

/** Delegate a parent key to one authenticated user and branch for at most fifteen minutes. */
export function issueClientSession(
  key: { id: string; key: string; expiresAt?: Date | null },
  userId: string,
  branch: string,
  now = Date.now(),
) {
  const expiresAt = Math.min(now + 15 * 60_000, key.expiresAt?.getTime() ?? Infinity);
  if (expiresAt <= now) throw new UnauthorizedException("API key has expired");
  const body = Buffer.from(JSON.stringify({ keyId: key.id, userId, branch, expiresAt })).toString(
    "base64url",
  );
  metrics.clientSessions.inc();
  return {
    token: `ss_session.${body}.${signature(body, Buffer.byteLength(key.key) > 64 ? key.key : clientSessionSigningKey(key.key))}`,
    expiresAt,
  };
}

/** Decode only to locate the parent record. Authorization must verify the signature afterward. */
export function readClientSession(token: string): ClientSession {
  try {
    if (token.length > 4096) throw new Error();
    const [prefix, body, mac, extra] = token.split(".");
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    if (
      prefix !== "ss_session" ||
      !mac ||
      extra !== undefined ||
      typeof data.keyId !== "string" ||
      typeof data.userId !== "string" ||
      !data.userId ||
      data.userId.length > 128 ||
      typeof data.branch !== "string" ||
      !Number.isSafeInteger(data.expiresAt)
    )
      throw new Error();
    return data;
  } catch {
    throw new UnauthorizedException("Invalid client session");
  }
}

/** Recheck expiry and the current parent secret so rotation immediately revokes delegated sessions. */
export function verifyClientSession(token: string, key: string, now = Date.now()): ClientSession {
  const data = readClientSession(token);
  if (
    data.expiresAt <= now ||
    ![clientSessionSigningKey(key), key].some((material) => validSessionMac(token, material))
  )
    throw new UnauthorizedException("Invalid or expired client session");
  return data;
}

/** A retiring slot can validate short-lived sessions without retaining its old API secret. */
export function clientSessionSigningKey(secret: string) {
  return createHmac("sha256", secret).update("sync-store-client-session-signing-key-v2").digest();
}

export function validSessionMac(token: string, material: string | Buffer) {
  const [, body, mac] = token.split(".");
  const expected = Buffer.from(signature(body, material));
  const supplied = Buffer.from(mac);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function signature(body: string, key: string | Buffer): string {
  return createHmac("sha256", key)
    .update("sync-store-client-session:" + body)
    .digest("base64url");
}

export function delegatedSession(
  key: Parameters<typeof issueClientSession>[0] & {
    tenantId?: string | null;
    canRead: boolean;
    canWrite: boolean;
  },
  userId: string,
  branch: string,
  access: import("./access-policy").AccessPolicy,
  storageUserId: string,
) {
  return {
    ...issueClientSession(key, userId, branch),
    userId,
    branch,
    cacheScope: createHash("sha256")
      .update(
        JSON.stringify([key.id, key.tenantId, access, key.canRead, key.canWrite, storageUserId]),
      )
      .digest("hex"),
  };
}
