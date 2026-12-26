import { createLocalJWKSet, createRemoteJWKSet, jwtVerify } from "jose";
import { TLSSocket } from "node:tls";
import { randomUUID } from "node:crypto";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import * as z from "zod";
import { accessPolicy } from "../sync-storage/services/access-policy";
import { identifier, operation, type Context } from "./operation";

const binding = z.strictObject({
  keyId: identifier,
  subject: z.string().min(1).max(256),
  provider: z.enum(["oidc", "spiffe"]),
});
type Binding = z.infer<typeof binding> & { _id: string; owner: string };
const table = (db: Context["database"]) => db.native.collection<Binding>("workload_bindings");
async function parent(db: Context["database"], b: Binding) {
  const record = await db.orm.api_keys.where({ id: b.keyId }).first();
  const scopes: string[] = JSON.parse(record?.scopes ?? "[]");
  if (
    !record ||
    !record.isActive ||
    scopes.includes("*") ||
    scopes.includes("admin") ||
    JSON.stringify([record.tenantId ?? null, accessPolicy(record).projectId]) !== b.owner
  )
    throw new ForbiddenException("Dedicated project key required");
  return record;
}
function issuerKeys() {
  const local = process.env.WORKLOAD_JWKS;
  const remote = process.env.WORKLOAD_JWKS_URL;
  if (!remote) return local ? createLocalJWKSet(JSON.parse(local)) : undefined;
  const url = new URL(remote);
  if (local || url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Error("Configure exactly one trusted workload key source over HTTPS");
  return createRemoteJWKSet(url, {
    timeoutDuration: 3000,
    cooldownDuration: 30000,
    cacheMaxAge: 300000,
  });
}
const keys = issuerKeys();
export async function verifyWorkload(
  token: string,
  subject: string,
  issuer: string,
  audience: string,
  jwks: NonNullable<ReturnType<typeof issuerKeys>>,
) {
  await jwtVerify(token, jwks, {
    issuer,
    audience,
    subject,
    algorithms: ["RS256", "ES256", "EdDSA"],
    requiredClaims: ["exp", "iat", "sub"],
    maxTokenAge: 300,
  });
}
export async function workloadCredential(db: Context["database"], raw: string, socket: unknown) {
  const [, id, ...rest] = raw.split(".");
  if (raw.length > 16384 || !z.uuid().safeParse(id).success) throw new UnauthorizedException();
  const b = await table(db).findOne({ _id: id });
  if (!b) throw new UnauthorizedException();
  if (b.provider === "spiffe") {
    if (
      rest.length ||
      !(socket instanceof TLSSocket) ||
      !socket.authorized ||
      socket.getPeerCertificate()?.subjectaltname !== "URI:" + b.subject
    )
      throw new UnauthorizedException();
  } else {
    const { WORKLOAD_ISSUER: issuer, WORKLOAD_AUDIENCE: audience } = process.env;
    if (!issuer || !audience || !keys) throw new UnauthorizedException();
    try {
      await verifyWorkload(rest.join("."), b.subject, issuer, audience, keys);
    } catch {
      throw new UnauthorizedException();
    }
  }
  return { record: await parent(db, b), session: null, previous: null };
}
export const workload_identity = {
  list: operation(
    "admin:read",
    "List up to 100 workload mappings",
    z.strictObject({}),
    {},
    async (ctx) =>
      table(ctx.database)
        .find({ owner: ctx.owner }, { projection: { owner: 0 } })
        .limit(100)
        .toArray(),
  ),
  bind: operation(
    "admin:write",
    "Bind a service account to a restricted project key",
    binding,
    { keyId: "service-key", subject: "system:serviceaccount:demo:app", provider: "oidc" },
    async (ctx, v) => {
      if (v.provider === "spiffe" && !/^spiffe:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._/-]+$/.test(v.subject))
        throw new ForbiddenException();
      const row = { ...v, owner: ctx.owner, _id: randomUUID() };
      await parent(ctx.database, row);
      await table(ctx.database).insertOne(row);
      return { id: row._id };
    },
  ),
  revoke: operation(
    "admin:write",
    "Remove a workload mapping",
    z.strictObject({ id: z.uuid() }),
    { id: "00000000-0000-4000-8000-000000000000" },
    async (ctx, v) => ({
      revoked:
        (await table(ctx.database).deleteOne({ _id: v.id, owner: ctx.owner })).deletedCount === 1,
    }),
  ),
};
