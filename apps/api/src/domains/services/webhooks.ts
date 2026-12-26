import { createHmac, randomUUID } from "node:crypto";
import * as z from "zod";
import { type Db, type ClientSession } from "mongodb";
import { operation } from "./operation";

const targets = z
  .array(
    z.strictObject({
      tenant: z.string().nullable(),
      project: z.string(),
      name: z.string().regex(/^[A-Za-z0-9][\w-]{0,63}$/),
      url: z.url({ protocol: /^https$/ }),
      secret: z.string().min(32),
    }),
  )
  .refine(
    (rows) =>
      new Set(rows.map((t) => JSON.stringify([t.tenant, t.project, t.name]))).size === rows.length,
    "Webhook names must be unique within a project",
  )
  .parse(JSON.parse(process.env.SYNC_WEBHOOK_TARGETS ?? "[]"));
type Delivery = {
  _id: string;
  owner: string;
  namespace: string;
  body: string;
  attempt: number;
  due?: Date;
  expiresAt: Date;
  state: string;
  status?: number;
};
const deliveries = (db: Db) => db.collection<Delivery>("webhook_deliveries");
export async function enqueueHooks(
  db: Db,
  session: ClientSession | undefined,
  tenant: string,
  project: string,
  event: { id: string; key: string; action: string },
) {
  const rows = targets
    .filter((t) => (t.tenant ?? "default") === tenant && t.project === project)
    .map((t) => ({
      _id: randomUUID(),
      owner: JSON.stringify([t.tenant, project]),
      namespace: t.name,
      body: JSON.stringify(event),
      attempt: 0,
      due: new Date(),
      expiresAt: new Date(Date.now() + 604800000),
      state: "pending",
    }));
  if (rows.length) await deliveries(db).insertMany(rows, { session });
}
export async function deliverHook(db: Db) {
  if (!targets.length) return;
  const table = deliveries(db);
  const due = await table
    .find({ due: { $lte: new Date() } }, { projection: { _id: 1 } })
    .sort({ due: 1 })
    .limit(8)
    .toArray();
  await Promise.all(due.map(({ _id }) => sendDelivery(table, _id)));
}
async function sendDelivery(table: ReturnType<typeof deliveries>, _id: string) {
  const row = await table.findOneAndUpdate(
    { _id, due: { $lte: new Date() } },
    { $inc: { attempt: 1 }, $set: { due: new Date(Date.now() + 30000), state: "sending" } },
    { sort: { due: 1 }, returnDocument: "after" },
  );
  if (!row) return;
  // A worker may have died during the final send. Never issue a sixth request.
  if (row.attempt > 5) {
    await table.updateOne(
      { _id, attempt: row.attempt },
      { $set: { state: "failed", attempt: 5 }, $unset: { due: 1 } },
    );
    return;
  }
  const target = targets.find(
    (t) => t.name === row.namespace && JSON.stringify([t.tenant, t.project]) === row.owner,
  );
  let status = 0;
  if (target) {
    const timestamp = String(Date.now());
    const mac = createHmac("sha256", target.secret)
      .update(timestamp + "." + row.body)
      .digest("hex");
    try {
      const response = await fetch(target.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-sync-timestamp": timestamp,
          "x-sync-signature": mac,
        },
        body: row.body,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      status = response.status;
      await response.body?.cancel();
    } catch {
      status = 0;
    }
  }
  const ok = status >= 200 && status < 300;
  const retry = !ok && row.attempt < 5;
  await table.updateOne(
    { _id: row._id, attempt: row.attempt, state: "sending", due: row.due },
    {
      $set: {
        status,
        state: ok ? "delivered" : retry ? "pending" : "failed",
        ...(retry ? { due: new Date(Date.now() + 1000 * 2 ** row.attempt) } : {}),
      },
      ...(!retry ? { $unset: { due: 1 } } : {}),
    },
  );
}
export const webhooks = {
  history: operation(
    "webhooks:read",
    "Inspect the last 50 deliveries for the configured destination.",
    z.strictObject({}),
    {},
    async ({ owner, namespace, database }) =>
      deliveries(database.native)
        .find({ owner, namespace }, { projection: { body: 0, owner: 0 } })
        .sort({ expiresAt: -1 })
        .limit(50)
        .toArray(),
  ),
  retry: operation(
    "webhooks:write",
    "Requeue one exhausted webhook delivery.",
    z.strictObject({ id: z.uuid() }),
    { id: "00000000-0000-4000-8000-000000000000" },
    async ({ database, owner, namespace }, i) => ({
      queued:
        (
          await deliveries(database.native).updateOne(
            { _id: i.id, owner, namespace, state: "failed" },
            { $set: { attempt: 0, due: new Date(), state: "pending" } },
          )
        ).matchedCount === 1,
    }),
  ),
};
