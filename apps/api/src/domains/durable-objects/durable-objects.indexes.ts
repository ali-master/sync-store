import type { Db } from "mongodb";

export const durableReceipts = { collection: "durable_object_receipts", seconds: 86400 };

export async function ensureDurableObjectIndexes(db: Db) {
  await db
    .collection(durableReceipts.collection)
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db
    .collection("durable_objects")
    .createIndex(
      { owner: 1, namespace: 1, id: 1, version: 1, updatedAt: 1 },
      { partialFilterExpression: { exists: true } },
    );
}
