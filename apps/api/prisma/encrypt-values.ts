import { parseArgs } from "node:util";
import { MongoClient, type Document, type Filter } from "mongodb";
import {
  configureValueEncryption,
  needsValueRewrite,
  openValue,
  protectsTenant,
  sealValue,
  tenantOfOwner,
} from "../src/modules/db/value-cipher";
import { storageTenant } from "../src/domains/sync-storage/services/access-policy";
import {
  receiptTenant,
  sealReceiptResult,
} from "../src/domains/sync-storage/repositories/receipt-cipher";

const fields: Record<string, string[]> = {
  sync_storage_items: ["value", "metadata"],
  storage_history: ["value", "metadata"],
  version_blobs: ["value", "metadata"],
  sync_conflicts: ["originalValue", "conflictingValue", "resolvedValue"],
  kv_entries: ["json"],
  durable_objects: ["value"],
  queue_jobs: ["json"],
  mutation_receipts: ["sealedResult"],
  durable_object_receipts: ["sealedResult"],
};
function owner(collection: string, row: Document) {
  if (collection === "mutation_receipts" || collection === "durable_object_receipts")
    return receiptTenant(collection, row._id);
  if (["kv_entries", "durable_objects", "queue_jobs"].includes(collection))
    return tenantOfOwner(row.owner);
  return storageTenant(collection === "version_blobs" ? row.owner : row.userId);
}
// A receipt embeds its scope as the first JSON array element. Escape each nesting level exactly as the writer does.
const arrayStringPrefix = (text: string) => "[" + JSON.stringify(text).slice(0, -1);
const anchored = (prefix: string) =>
  new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
type StoredRow = Document & { _id: string };
function candidates(collection: string, tenant: string): Filter<StoredRow> {
  const backend = "[" + JSON.stringify(tenant === "default" ? null : tenant) + ",";
  if (["kv_entries", "durable_objects", "queue_jobs"].includes(collection))
    return { owner: anchored(backend) };
  if (collection === "durable_object_receipts")
    return { _id: { $regex: anchored(arrayStringPrefix(arrayStringPrefix(backend))) } };
  const receipt = collection === "mutation_receipts";
  const prefix = "tenant:" + (tenant === "default" ? "" : tenant + ":");
  const pattern = anchored(receipt ? arrayStringPrefix(prefix) : prefix);
  const field = receipt ? "_id" : collection === "version_blobs" ? "owner" : "userId";
  return { [field]: tenant === "default" ? { $not: pattern } : pattern };
}
function changes(tenant: string, row: Document, names: string[]) {
  const set: Document = {};
  for (const name of names)
    if (typeof row[name] === "string" && needsValueRewrite(tenant, row[name]))
      set[name] = sealValue(tenant, openValue(tenant, row[name]));
  return set;
}

/** Re-read each candidate inside a snapshot transaction before updating its payload or embedded outbox. */
export async function encryptExisting(client: MongoClient, tenant: string, apply: boolean) {
  if (!protectsTenant(tenant)) throw new Error("Tenant has no configured value key");
  const totals: Record<string, number> = {};
  const db = client.db();
  for (const [name, names] of Object.entries(fields)) {
    const rows = db.collection<StoredRow>(name);
    totals[name] = 0;
    for await (const { _id } of rows
      .find(candidates(name, tenant), { projection: { _id: 1 } })
      .batchSize(250)) {
      const updated = await client.withSession((session) =>
        session.withTransaction(
          async () => {
            const row = await rows.findOne({ _id }, { session, promoteValues: false });
            if (!row || owner(name, row) !== tenant) return false;
            const set = changes(tenant, row, names);
            if (name === "sync_storage_items" && Array.isArray(row.outbox)) {
              let dirty = false;
              const outbox = row.outbox.map((event) => {
                const patch = changes(tenant, event, ["value", "metadata"]);
                if (Object.keys(patch).length) dirty = true;
                return { ...event, ...patch };
              });
              if (dirty) set.outbox = outbox;
            }
            if (
              (name === "mutation_receipts" || name === "durable_object_receipts") &&
              !row.sealedResult
            ) {
              set.sealedResult = sealReceiptResult(tenant, row.result);
              set.result = null;
            }
            if (!Object.keys(set).length) return false;
            if (apply) await rows.updateOne({ _id }, { $set: set }, { session });
            return true;
          },
          { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
        ),
      );
      if (updated) totals[name]++;
    }
  }
  return totals;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { tenant: { type: "string" }, apply: { type: "boolean", default: false } },
  });
  if (!process.env.DATABASE_URL || !process.env.SYNC_VALUE_KEYS_FILE || !values.tenant)
    throw new Error("Set DATABASE_URL and SYNC_VALUE_KEYS_FILE and pass --tenant <id>");
  const client = new MongoClient(process.env.DATABASE_URL);
  try {
    await configureValueEncryption(client.db(), process.env.SYNC_VALUE_KEYS_FILE, {
      register: Boolean(values.apply),
    });
    console.log(
      JSON.stringify({
        applied: values.apply,
        rows: await encryptExisting(client, values.tenant, Boolean(values.apply)),
      }),
    );
  } finally {
    await client.close();
  }
}
