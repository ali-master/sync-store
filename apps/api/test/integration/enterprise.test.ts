import { scenario } from "./enterprise";
import { expect } from "bun:test";
import { enforcePermissions } from "../../src/domains/services/permissions";

scenario("permissions", async (ctx, call) => {
  const draft = {
    version: 0,
    policy: { roles: [], bindings: [{ principal: "revoked", roles: [] }] },
  };
  const results = await Promise.allSettled([call("save", draft), call("save", draft)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await call("show", {})).version).toBe(1);
  expect((await call("show", {}, { owner: "other" })).version).toBe(0);
  await expect(
    enforcePermissions(ctx.database, ctx.owner, {
      principal: "revoked",
      scope: "kv:read",
      hour: 0,
    }),
  ).rejects.toThrow("denied");
});
