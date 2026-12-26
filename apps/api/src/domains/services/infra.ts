import { createHash } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import * as z from "zod";
import { operation, type Context } from "./operation";
import { policy, permissions, validatePolicy } from "./permissions";
const desired = z.strictObject({ policy });
const sample = { policy: { roles: [], bindings: [] } };
async function plan(ctx: Context, input: z.infer<typeof desired>) {
  validatePolicy(input.policy);
  const active = (await permissions.show.run(ctx, {})) as {
    version: number;
    policy: z.infer<typeof policy>;
  };
  const changed = (["roles", "bindings"] as const).filter(
    (k) => JSON.stringify(active.policy[k]) !== JSON.stringify(input.policy[k]),
  );
  const digest = createHash("sha256")
    .update(JSON.stringify([ctx.owner, active.version, input.policy]))
    .digest("hex");
  return { changed, digest, version: active.version };
}
export const infra = {
  plan: operation(
    "admin:read",
    "Compare the desired permission manifest with live state",
    desired,
    sample,
    plan,
  ),
  apply: operation(
    "admin:write",
    "Apply the exact reviewed plan unless state has drifted",
    desired.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }),
    { ...sample, digest: "0".repeat(64) },
    async (ctx, v) => {
      const current = await plan(ctx, v);
      if (current.digest !== v.digest) throw new ConflictException("Plan changed");
      if (!current.changed.length) return { version: current.version };
      return permissions.save.run(ctx, { policy: v.policy, version: current.version });
    },
  ),
};
