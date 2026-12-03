import "reflect-metadata";
import { describe, expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { SetItemCommand } from "../../src/domains/sync-storage/commands/impl/set-item.command";
import { SetItemHandler } from "../../src/domains/sync-storage/commands/handlers/set-item.handler";
import { SyncStorageRepository } from "../../src/domains/sync-storage/repositories/sync-storage.repository";
import { ConflictResolutionService } from "../../src/domains/sync-storage/services/conflict-resolution.service";
import type { Database } from "../../src/modules/db";

test("schema comparison preserves own JSON keys, type changes, and version mismatch priority", () => {
  const service = new ConflictResolutionService({} as Database);
  const current = {
    value: '{"toString":1,"__proto__":false,"same":true}',
    instanceId: "writer",
    version: 3,
    lastModified: new Date(0),
  };
  const difference = service.compareStoredItem(
    current,
    '{"same":true,"constructor":null,"__proto__":"text"}',
    3,
    "writer",
  );
  expect(difference.conflictData.schemaChanges).toEqual({
    added: ["constructor"],
    removed: ["toString"],
    typeChanged: [{ key: "__proto__", from: "boolean", to: "string" }],
  });
  expect(service.compareStoredItem(current, current.value, 2).conflictData.type).toBe(
    "version_mismatch",
  );
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("transactional set command", () => {
  test("reuses the stored value for conflicts and treats a tombstone as a fresh value", async () => {
    const client = new MongoClient(process.env.TEST_DATABASE_URL!, { monitorCommands: true });
    const native = client.db(`set_item_${crypto.randomUUID().replaceAll("-", "")}`);
    const database = { client, native } as Database;
    const repository = new SyncStorageRepository(database);
    const conflicts = new ConflictResolutionService(database);
    const handler = new SetItemHandler(repository, conflicts);
    let reads = 0;
    client.on("commandStarted", ({ command }) => {
      if (command.find === "sync_storage_items") reads++;
    });

    try {
      const first = await handler.execute(
        new SetItemCommand("owner", "one", "key", false, { old: 1 }),
      );
      // Older records may contain valid JSON with a different spelling. Preserve the exact conflict evidence.
      const originalValue = ' { "before" : 1 } ';
      const items = native.collection("sync_storage_items");
      await items.updateOne({ userId: "owner", key: "key" }, { $set: { value: originalValue } });
      const overwrite = new SetItemCommand("owner", "two", "key", null, { added: 2 }, "receipt");
      reads = 0;
      const second = await handler.execute(overwrite);
      expect(reads).toBe(1);
      expect(second.version).toBe(2);
      expect(second.value).toBeNull();
      expect(second.metadata).toMatchObject({ old: 1, added: 2 });
      await handler.execute(overwrite);
      const entries = await native
        .collection("sync_conflicts")
        .find({ itemId: first.id })
        .toArray();
      expect(entries).toHaveLength(1);
      expect(entries[0].originalValue).toBe(originalValue);
      expect(entries[0].conflictingValue).toBe("null");

      await repository.delete("owner", "key");
      const fresh = await handler.execute(new SetItemCommand("owner", "three", "key", false));
      expect(fresh.version).toBe(4);
      expect(fresh.metadata).toBeUndefined();
      expect(fresh.value).toBe(false);
      expect(await native.collection("sync_conflicts").countDocuments()).toBe(1);
      expect(await repository.history("owner", "key")).toHaveLength(4);
      const stored = await items.findOne({ userId: "owner", key: "key" });
      expect(stored?.outbox.map((event: { version: number }) => event.version)).toEqual([
        1, 2, 3, 4,
      ]);
    } finally {
      try {
        await native.dropDatabase();
      } finally {
        await client.close();
      }
    }
  });
});
