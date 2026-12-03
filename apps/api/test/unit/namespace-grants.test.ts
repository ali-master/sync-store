import { expect, test } from "bun:test";
import { assertNamespaceGrant } from "../../src/domains/server-storage/namespace-grants";
import { keySettings } from "../../src/domains/admin/admin.validation";
import { validateAccess } from "../../src/domains/sync-storage/services/access-policy";

test("backend namespace grants are exact, scoped and preserved by older policy editors", () => {
  const access = { projectId: "orders", readPrefixes: [], writePrefixes: [] };
  const backendNamespaces = { "kv:read": ["orders"], "durable-objects:write": ["totals.v1"] };
  const metadata = JSON.stringify({ other: 12, access: { ...access, backendNamespaces } });
  expect(JSON.parse(keySettings({ access }, "[]", metadata).metadata)).toEqual(
    JSON.parse(metadata),
  );
  expect(
    JSON.parse(
      keySettings({ access: { ...access, backendNamespaces: {} } }, "[]", metadata).metadata,
    ).access.backendNamespaces,
  ).toEqual({});
  expect(() => assertNamespaceGrant(backendNamespaces, "kv:read", "orders")).not.toThrow();
  expect(() => assertNamespaceGrant(backendNamespaces, "kv:read", "Orders")).toThrow();
  expect(() => assertNamespaceGrant(backendNamespaces, "kv:read", undefined)).toThrow();
  expect(() =>
    assertNamespaceGrant(backendNamespaces, "durable-objects:write", "orders"),
  ).toThrow();
  expect(() => assertNamespaceGrant(backendNamespaces, "admin", undefined)).toThrow();
  for (const invalid of [
    { "kv:read": ["*"] },
    { "kv:read": ["a.b"] },
    { admin: ["a"] },
    { "kv:read": [] },
  ])
    expect(() => validateAccess({ ...access, backendNamespaces: invalid })).toThrow();
});
