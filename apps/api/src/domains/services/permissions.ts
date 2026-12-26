import { BlockList, isIP } from "node:net";
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";

const hour = z.int().min(0).max(23);
const scope = z.union([
  z.literal("*"),
  z.string().regex(/^[a-z-]+$/),
  z.string().regex(/^[a-z-]+:[a-z-]+$/),
]);
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const rule = z.strictObject({
  effect: z.enum(["allow", "deny"]),
  scope,
  targetNamespace: identifier.optional(),
  prefix: z.string().min(1).max(128).optional(),
  cidr: z.union([z.cidrv4(), z.cidrv6()]).optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  hours: z.array(hour).min(1).max(24).optional(),
  device: fingerprint.optional(),
});
const principal = z.string().regex(/^[A-Za-z0-9:_-]{1,160}$/);
export const policy = z.strictObject({
  roles: z
    .array(
      z.strictObject({
        name: identifier,
        inherits: z.array(identifier).max(16),
        rules: z.array(rule).max(32),
      }),
    )
    .max(64),
  bindings: z.array(z.strictObject({ principal, roles: z.array(identifier).max(16) })).max(512),
});
const facts = z.strictObject({
  principal,
  scope,
  targetNamespace: identifier.optional(),
  key: z.string().max(512).optional(),
  ip: z.union([z.ipv4(), z.ipv6()]).optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  hour,
  device: fingerprint.optional(),
});
type Policy = z.infer<typeof policy>;
type Facts = z.infer<typeof facts>;
type Row = { _id: string; version: number; policy: Policy; actor: string; updatedAt: Date };
export function validatePolicy(input: Policy) {
  const roles = new Map(input.roles.map((r) => [r.name, r]));
  if (
    roles.size !== input.roles.length ||
    new Set(input.bindings.map((b) => b.principal)).size !== input.bindings.length
  )
    throw new BadRequestException("Duplicate role or principal");
  const active = new Set<string>(),
    done = new Set<string>();
  function visit(name: string) {
    if (done.has(name)) return;
    const role = roles.get(name);
    if (!role || active.has(name))
      throw new BadRequestException("Unknown role or inheritance cycle");
    active.add(name);
    role.inherits.forEach(visit);
    active.delete(name);
    done.add(name);
  }
  roles.forEach((r) => visit(r.name));
  input.bindings.forEach((b) => b.roles.forEach(visit));
}
function contains(cidr: string, ip?: string) {
  if (!ip || !isIP(ip)) return false;
  const [address, bits] = cidr.split("/");
  const list = new BlockList();
  list.addSubnet(address, Number(bits), isIP(address) === 6 ? "ipv6" : "ipv4");
  return list.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

/** Unbound identities keep their existing grants. Bindings can only narrow those grants. */
export function decide(input: Policy, f: Facts) {
  const binding = input.bindings.find((b) => b.principal === f.principal);
  if (!binding) return { decision: "unchanged" as const, matched: [] };
  const roles = new Map(input.roles.map((r) => [r.name, r]));
  const seen = new Set<string>(),
    matched = new Set<string>();
  let denied = false;
  function visit(name: string) {
    if (seen.has(name)) return;
    seen.add(name);
    const role = roles.get(name);
    if (!role) {
      denied = true;
      return;
    }
    role.inherits.forEach(visit);
    for (const r of role.rules) {
      const deny = r.effect === "deny";
      if (r.scope !== "*" && r.scope !== f.scope) continue;
      if (
        r.targetNamespace &&
        (f.targetNamespace ? r.targetNamespace !== f.targetNamespace : !deny)
      )
        continue;
      // A list, batch or subscription could include a denied prefix.
      if (r.prefix && (f.key === undefined ? !deny : !f.key.startsWith(r.prefix))) continue;
      if (r.hours && !r.hours.includes(f.hour)) continue;
      if (r.device && (f.device ? r.device !== f.device : !deny)) continue;
      if (r.country && (f.country ? r.country !== f.country : !deny)) continue;
      if (r.cidr && (f.ip ? !contains(r.cidr, f.ip) : !deny)) continue;
      matched.add(name);
      denied ||= deny;
    }
  }
  binding.roles.forEach(visit);
  return {
    decision: denied || !matched.size ? ("deny" as const) : ("allow" as const),
    matched: [...matched],
  };
}
export async function enforcePermissions(db: Context["database"], owner: string, f: Facts) {
  const [tenant] = JSON.parse(owner);
  const owners = tenant ? [owner, JSON.stringify([tenant, null])] : [owner];
  const matches = await db.native
    .collection<Row>("service_permissions")
    .find(
      { _id: { $in: owners }, "policy.bindings.principal": f.principal },
      { projection: { "policy.roles": 1, "policy.bindings.$": 1 } },
    )
    .limit(owners.length)
    .toArray();
  if (matches.some((row) => decide(row.policy, f).decision === "deny"))
    throw new ForbiddenException("Project policy denied access");
}

function policyId(ctx: Context, organization?: boolean) {
  if (!organization) return ctx.owner;
  if (!ctx.tenant || ctx.project !== "default")
    throw new ForbiddenException("Tenant default project required");
  return JSON.stringify([ctx.tenant, null]);
}
const sample: Policy = {
  roles: [
    {
      name: "reader",
      inherits: [],
      rules: [{ scope: "kv:read", effect: "allow", targetNamespace: "catalog", prefix: "public/" }],
    },
  ],
  bindings: [{ principal: "key-id", roles: ["reader"] }],
};
const rows = (ctx: Context) => ctx.database.native.collection<Row>("service_permissions");
export const permissions = {
  show: operation(
    "admin:read",
    "Inspect active roles and key assignments",
    z.strictObject({ organization: z.boolean().optional() }),
    { organization: false },
    async (ctx, v) => ({
      ...((await rows(ctx).findOne(
        { _id: policyId(ctx, v.organization) },
        { projection: { _id: 0 } },
      )) ?? { version: 0, policy: { roles: [], bindings: [] } }),
      ...(v.organization ? { organization: true } : {}),
    }),
  ),
  simulate: operation(
    "admin:read",
    "Preview a draft policy without granting access",
    z.strictObject({ policy, facts }),
    {
      policy: sample,
      facts: {
        principal: "key-id",
        scope: "kv:read",
        hour: 12,
        targetNamespace: "catalog",
        key: "public/theme",
      },
    },
    async (_, v) => {
      validatePolicy(v.policy);
      return decide(v.policy, v.facts);
    },
  ),
  save: operation(
    "admin:write",
    "Replace the policy if the revision still matches",
    z.strictObject({
      version: z.int().nonnegative(),
      policy,
      organization: z.boolean().optional(),
    }),
    { version: 0, policy: sample, organization: false },
    async (ctx, v) => {
      validatePolicy(v.policy);
      if (
        v.policy.bindings.some(
          (b) => b.principal === (ctx.operator ? "sso:" + ctx.operator : ctx.actor),
        )
      )
        throw new ForbiddenException("Keep the editing administrator unbound");
      const row = {
        _id: policyId(ctx, v.organization),
        version: v.version + 1,
        policy: v.policy,
        actor: ctx.operator ?? ctx.actor,
        updatedAt: new Date(),
      };
      try {
        const result = await rows(ctx).replaceOne({ _id: row._id, version: v.version }, row, {
          upsert: v.version === 0,
        });
        if (result.matchedCount || result.upsertedCount) return { version: row.version };
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
      }
      throw new ConflictException("Reload the current policy");
    },
  ),
};

const countries = z
  .array(
    z.strictObject({
      cidr: z.union([z.cidrv4(), z.cidrv6()]),
      country: z.string().regex(/^[A-Z]{2}$/),
    }),
  )
  .max(512)
  .parse(JSON.parse(process.env.POLICY_NETWORKS ?? "[]"));
export function networkCountry(ip?: string) {
  return countries.find((r) => contains(r.cidr, ip))?.country;
}
