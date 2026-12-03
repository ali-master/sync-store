import { BadRequestException } from "@nestjs/common";
import { encodeStorageJson } from "../server-storage/json";

const invalidKeyChars = /[\u0000-\u001f\u007f-\u009f\p{Cs}]/u;

export function kvNamespace(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value))
    throw new BadRequestException("Invalid KV namespace");
  return value;
}

function keyPart(value: unknown): string {
  if (typeof value !== "string" || Buffer.byteLength(value) > 128 || invalidKeyChars.test(value))
    throw new BadRequestException("Invalid KV key or prefix");
  return value;
}

export function kvKey(value: unknown): string {
  const key = keyPart(value);
  if (!key || key === "." || key === "..") throw new BadRequestException("Invalid KV key");
  return key;
}

export function kvBatchKeys(body: unknown): string[] {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !Object.hasOwn(body, "keys")
  )
    throw new BadRequestException("Expected a JSON body containing keys");
  const { keys } = body as { keys: unknown };
  if (!Array.isArray(keys) || !keys.length || keys.length > 32)
    throw new BadRequestException("A KV batch must contain 1 to 32 keys");
  return Array.from(keys, kvKey);
}

export function kvWrite(body: unknown) {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    !Object.hasOwn(body, "value")
  )
    throw new BadRequestException("Expected a JSON body containing value");
  if (Object.keys(body).some((field) => field !== "value" && field !== "ttlSeconds"))
    throw new BadRequestException("Unknown KV write option");
  const { value, ttlSeconds } = body as { value: unknown; ttlSeconds?: number };
  if (
    ttlSeconds !== undefined &&
    (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 31_536_000)
  )
    throw new BadRequestException("ttlSeconds must be an integer between 1 and 31536000");
  const json = encodeStorageJson(value, "KV value");
  return {
    json,
    expiresAt: ttlSeconds === undefined ? null : new Date(Date.now() + ttlSeconds * 1000),
  };
}

export interface KvListOptions {
  prefix?: string;
  cursor?: string;
  limit?: string | number;
}

/** UTF-8 binary ordering follows Unicode scalar order. Increment the last non-maximal scalar. */
function prefixEnd(prefix: string): string | undefined {
  const chars = Array.from(prefix);
  for (let i = chars.length - 1; i >= 0; i--) {
    const cp = chars[i].codePointAt(0)!;
    if (cp < 0x10ffff)
      return chars.slice(0, i).join("") + String.fromCodePoint(cp === 0xd7ff ? 0xe000 : cp + 1);
  }
  return undefined;
}

export function kvPage({ prefix = "", cursor, limit = 50 }: KvListOptions) {
  keyPart(prefix);
  if (cursor !== undefined && !kvKey(cursor).startsWith(prefix))
    throw new BadRequestException("KV cursor must match the prefix");
  if (typeof limit === "string" && !/^\d{1,3}$/.test(limit))
    throw new BadRequestException("KV list limit must be an integer between 1 and 100");
  const count = typeof limit === "string" ? Number(limit) : limit;
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new BadRequestException("KV list limit must be an integer between 1 and 100");
  const end = prefixEnd(prefix);
  return {
    count,
    range: {
      ...(cursor === undefined ? { $gte: prefix } : { $gt: cursor }),
      ...(end === undefined ? {} : { $lt: end }),
    },
  };
}
