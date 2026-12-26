import { expect, test } from "bun:test";
import { kvKey, kvNamespace, kvPage, kvWrite } from "../../src/domains/kv/kv.validation";

test("KV validates UTF-8 bytes, TTL, and values without JSON coercion", () => {
  expect(kvKey("😀".repeat(32))).toHaveLength(64);
  for (const key of ["", ".", "..", "\u0000", "\ud800", "😀".repeat(33)]) {
    expect(() => kvKey(key)).toThrow();
  }
  for (const namespace of ["", "a/b", "-x", "a".repeat(65)]) {
    expect(() => kvNamespace(namespace)).toThrow();
  }
  expect(kvWrite({ value: null })).toEqual({ json: "null", expiresAt: null });
  expect(kvWrite({ value: { a: 1 }, ttlSeconds: 1 }).expiresAt).toBeInstanceOf(Date);
  for (const ttlSeconds of [0, -1, 0.5, 31_536_001, null, "1"]) {
    expect(() => kvWrite({ value: true, ttlSeconds })).toThrow();
  }
  for (const value of [undefined, [NaN], { id: 2n }, new Date(), () => 1]) {
    expect(() => kvWrite({ value })).toThrow();
  }
  expect(() => kvWrite({ ttlSeconds: 1 })).toThrow();
  expect(() => kvWrite({ value: true, tenantId: "other" })).toThrow();
  expect(kvWrite({ value: "x".repeat(256 * 1024 - 2) }).json).toHaveLength(256 * 1024);
  expect(() => kvWrite({ value: "x".repeat(256 * 1024 - 1) })).toThrow("256 KiB");
  let deep: unknown = true;
  for (let i = 0; i < 64; i++) deep = [deep];
  expect(() => kvWrite({ value: deep })).not.toThrow();
  expect(() => kvWrite({ value: [deep] })).toThrow("64");
});

test("KV pagination validates cursor, limit, and Unicode prefix boundaries", () => {
  expect(kvPage({ prefix: "a.", cursor: "a.3", limit: "25" })).toEqual({
    count: 25,
    range: { $gt: "a.3", $lt: "a/" },
  });
  expect(kvPage({ prefix: "\ud7ff" }).range.$lt).toBe("\ue000");
  expect(kvPage({ prefix: "a\u{10ffff}" }).range.$lt).toBe("b");
  expect(kvPage({ prefix: "\u{10ffff}" }).range.$lt).toBeUndefined();
  for (const limit of ["0", "101", 1.1, NaN, "1e2", "1.5"]) {
    expect(() => kvPage({ limit })).toThrow();
  }
  expect(() => kvPage({ prefix: "a", cursor: "b" })).toThrow("prefix");
});
