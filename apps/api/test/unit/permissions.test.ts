import { expect, test } from "bun:test";
import { decide, validatePolicy, permissions } from "../../src/domains/services/permissions";
const policy = {
  bindings: [{ principal: "alice", roles: ["reader"] }],
  roles: [
    {
      name: "base",
      inherits: [],
      rules: [
        {
          scope: "kv:read",
          effect: "allow" as const,
          cidr: "10.0.0.0/8",
          hours: [10],
          targetNamespace: "catalog",
        },
      ],
    },
    {
      name: "reader",
      inherits: ["base"],
      rules: [{ scope: "*", effect: "deny" as const, prefix: "internal/" }],
    },
  ],
};
const f = {
  principal: "alice",
  scope: "kv:read",
  hour: 10,
  ip: "10.1.1.1",
  targetNamespace: "catalog",
  key: "test",
};
test("deny dominates inheritance including listing and missing context", () => {
  validatePolicy(policy);
  expect(decide(policy, f).decision).toBe("allow");
  for (const v of [
    { key: "internal/x" },
    { key: undefined },
    { hour: 11 },
    { scope: "admin" },
    { ip: "11.1.1.1" },
    { targetNamespace: "x" },
  ])
    expect(decide(policy, { ...f, ...v }).decision).toBe("deny");
  expect(decide(policy, { ...f, principal: "other" }).decision).toBe("unchanged");
});
test("reject malformed policies before any database operation", async () => {
  for (const inherits of [["reader"], ["missing"]])
    await expect(
      permissions.save.run({} as never, {
        version: 0,
        policy: { ...policy, roles: [{ ...policy.roles[1], inherits }] },
      }),
    ).rejects.toThrow("Unknown role");
});

import { mutualTls } from "../../src/mutual-tls";
test("partial TLS settings cannot silently enable an unprotected listener", () => {
  expect(mutualTls({})).toEqual({});
  expect(() => mutualTls({ SYNC_TLS_CERT: "test" })).toThrow("together");
});
