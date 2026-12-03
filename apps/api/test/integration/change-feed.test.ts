import "reflect-metadata";
import { describe, expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { SyncStorageRepository } from "../../src/domains/sync-storage/repositories/sync-storage.repository";
import { feedReader } from "../../src/domains/sync-storage/repositories/change-feed";

describe.skipIf(!process.env.TEST_DATABASE_URL)("transactional change feed", () => {
  test("pages over concurrent mutations, isolates readers, resumes tombstones and resets expired history", async () => {
    const client = await new MongoClient(process.env.TEST_DATABASE_URL!).connect();
    const native = client.db("change_feed_" + crypto.randomUUID().replaceAll("-", ""));
    const repo = new SyncStorageRepository({ client, native } as any);
    const user = "tenant:demo:alice";
    const reader = feedReader(
      user,
      { projectId: "default", readPrefixes: ["doc/"], writePrefixes: [] },
      { id: "k", allowedKeyPatterns: '["doc/*"]', blockedKeyPatterns: '["*/hidden"]' },
    );
    const put = (key: string, value: unknown, userId = user) =>
      repo.upsert({
        userId,
        instanceId: "test",
        key,
        value,
        metadata: { tag: "visible" },
        version: 1,
        timestamp: Date.now(),
        lastModified: new Date(),
      });
    try {
      await native
        .collection("sync_storage_items")
        .createIndex({ userId: 1, key: 1 }, { unique: true });
      await repo.onModuleInit();
      await put("doc/stable", false);
      const initial = await repo.snapshotWithCursor(user, reader);
      expect(initial.items.map((item) => [item.key, item.value])).toEqual([["doc/stable", false]]);
      await Promise.all([
        put("doc/first", 0),
        put("doc/second", false),
        put("doc/hidden", "secret"),
      ]);
      await put("private/none", true);
      await put("doc/foreign", "other account", "tenant:other:alice");
      await repo.delete(user, "doc/stable");
      await expect(
        repo.mutate(user, "rolled-back-id", {}, async () => {
          await put("doc/rolled-back", "secret");
          throw new Error("rollback");
        }),
      ).rejects.toThrow("rollback");
      for (let i = 0; i < 50; i++) await put("doc/page", i);
      const first = await repo.changes(user, reader, initial.cursor);
      expect(first.reset).toBe(false);
      if (first.reset) throw Error("unexpected reset");
      expect(first.hasMore).toBe(true);
      expect(first.changes.some((c) => c.type === "remove" && c.key === "doc/stable")).toBe(true);
      expect(first.changes.filter((c) => c.key === "doc/first")[0]?.value).toBe(0);
      expect(first.changes.filter((c) => c.key === "doc/second")[0]?.value).toBe(false);
      expect(first.changes.filter((c) => /hidden|private|rolled-back|foreign/.test(c.key))).toEqual(
        [],
      );
      await put("doc/after-watermark", null);
      const second = await repo.changes(user, reader, first.cursor);
      if (second.reset) throw Error("unexpected reset");
      expect(second.hasMore).toBe(false);
      expect(second.changes).toHaveLength(5);
      const tail = await repo.changes(user, reader, second.cursor);
      if (tail.reset) throw Error("unexpected reset");
      expect(tail.changes.map((c) => [c.key, c.value])).toEqual([["doc/after-watermark", null]]);
      const noChanges = await repo.changes(user, reader, tail.cursor);
      expect(noChanges).toMatchObject({ changes: [], hasMore: false });
      expect(await repo.changes("other", feedReader("other"), tail.cursor)).toEqual({
        reset: true,
      });
      expect(await repo.changes(user, feedReader(user), tail.cursor)).toEqual({ reset: true });
      await expect(repo.changes(user, reader, "bad")).rejects.toThrow("Invalid change cursor");
      await native
        .collection("storage_history")
        .updateMany({ key: "doc/page" }, { $set: { expiresAt: new Date(0) } });
      expect(await repo.changes(user, reader, initial.cursor)).toEqual({ reset: true });
      await native.collection("storage_change_events").deleteOne({ feedUser: user, sequence: 2 });
      expect(await repo.changes(user, reader, initial.cursor)).toEqual({ reset: true });
      const plan = await native
        .collection("storage_change_events")
        .find({ feedUser: user, sequence: { $gt: 10, $lte: 30 }, expiresAt: { $gt: new Date() } })
        .sort({ sequence: 1 })
        .limit(5)
        .explain("executionStats");
      expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain("sync_feed_pages");
      expect(plan.executionStats.totalKeysExamined).toBeLessThanOrEqual(6);
    } finally {
      await native.dropDatabase();
      await client.close();
    }
  }, 30_000);
});
