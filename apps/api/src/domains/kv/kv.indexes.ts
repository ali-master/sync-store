import type { Db } from "mongodb";

export const KV_COLLECTION = "kv_entries";

export async function ensureKvIndexes(db: Db): Promise<void> {
  await db
    .collection(KV_COLLECTION)
    .createIndexes([
      { key: { owner: 1, namespace: 1, key: 1, expiresAt: 1 } },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ]);
}
