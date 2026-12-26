import { createHash, randomUUID } from "node:crypto";
import { ForbiddenException } from "@nestjs/common";
import * as z from "zod";
import type { Database } from "../../modules/db";
import { key, operation } from "./operation";

type Agent = { _id: string; owner: string; keyId: string; allowed: string[]; approval: string[] };
type Request = {
  _id: string;
  owner: string;
  keyId: string;
  tool: string;
  digest: string;
  state: string;
  expiresAt: Date;
  reviewer?: string;
};
const policies = (db: Database) => db.native.collection<Agent>("service_agents");
const approvals = (db: Database) => db.native.collection<Request>("agent_approvals");
export async function checkAgent(
  db: Database,
  actor: { tenant: string | null; project: string; keyId: string },
  tool: string,
  input: unknown,
) {
  const owner = JSON.stringify([actor.tenant, actor.project]);
  const policy = await policies(db).findOne({ _id: JSON.stringify([owner, actor.keyId]) });
  if (!policy) return;
  if (!policy.allowed.includes(tool)) throw new ForbiddenException("Agent tool not allowed");
  if (!policy.approval.includes(tool)) return;
  const digest = createHash("sha256")
    .update(JSON.stringify([policy, tool, input]))
    .digest("hex");
  const query = { owner, keyId: actor.keyId, tool, digest };
  const ticket = await approvals(db).findOneAndDelete({
    ...query,
    state: "approved",
    expiresAt: { $gt: new Date() },
  });
  if (ticket) return;
  const existing = await approvals(db).findOne({
    ...query,
    state: "pending",
    expiresAt: { $gt: new Date() },
  });
  const id = existing?._id ?? randomUUID();
  if (!existing)
    await approvals(db).insertOne({
      _id: id,
      ...query,
      state: "pending",
      expiresAt: new Date(Date.now() + 300000),
    });
  throw new ForbiddenException("Human approval required for request " + id);
}
export const agents = {
  list: operation(
    "admin:read",
    "List up to 100 project agent key policies.",
    z.strictObject({}),
    {},
    async (ctx) => policies(ctx.database).find({ owner: ctx.owner }).limit(100).toArray(),
  ),
  pending: operation(
    "admin:read",
    "Review outstanding five-minute requests by key, tool and digest.",
    z.strictObject({}),
    {},
    async (ctx) =>
      approvals(ctx.database)
        .find({ owner: ctx.owner, state: "pending", expiresAt: { $gt: new Date() } })
        .limit(100)
        .toArray(),
  ),
  configure: operation(
    "admin:write",
    "Set an agent key allowlist and approval subset from the dashboard.",
    z.strictObject({ keyId: key, allowed: z.array(key).max(256), approval: z.array(key).max(256) }),
    { keyId: "agent-key-id", allowed: ["describe-access", "set-item"], approval: ["set-item"] },
    async (ctx, i) => {
      if (ctx.actor === i.keyId || i.approval.some((t) => !i.allowed.includes(t)))
        throw new ForbiddenException("Use a separate agent key and a subset of allowed tools");
      await policies(ctx.database).updateOne(
        { _id: JSON.stringify([ctx.owner, i.keyId]) },
        { $set: { owner: ctx.owner, ...i, revision: randomUUID() } },
        { upsert: true },
      );
      return { saved: true };
    },
  ),
  review: operation(
    "admin:write",
    "Approve a single retry or deny the request from a separate administrator key.",
    z.strictObject({ id: z.uuid(), approve: z.boolean() }),
    { id: "00000000-0000-4000-8000-000000000000", approve: false },
    async (ctx, i) => {
      const row = await approvals(ctx.database).updateOne(
        {
          _id: i.id,
          owner: ctx.owner,
          keyId: { $ne: ctx.actor },
          state: "pending",
          expiresAt: { $gt: new Date() },
        },
        { $set: { state: i.approve ? "approved" : "denied", reviewer: ctx.actor } },
      );
      if (!row.modifiedCount) throw new ForbiddenException("Request unavailable");
      return { reviewed: true };
    },
  ),
};
