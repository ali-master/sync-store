import type { Db } from "mongodb";

export async function ensureDurableObjectIndexes(db: Db) {
  await db
    .collection("durable_objects")
    .createIndex(
      { owner: 1, namespace: 1, id: 1, version: 1, updatedAt: 1 },
      { partialFilterExpression: { exists: true } },
    );
}
