import "reflect-metadata";
import { describe, expect, test } from "bun:test";
import { MongoClient, type Document } from "mongodb";
import type { Database } from "../../src/modules/db";
import { DurableObjectsService } from "../../src/domains/durable-objects/durable-objects.service";
import { ensureDurableObjectIndexes } from "../../src/domains/durable-objects/durable-objects.indexes";

describe.skipIf(!process.env.TEST_DATABASE_URL)("durable object compare-and-swap", () => {
  test("racing writers, tombstones, owner isolation, bounded values and cursor pages", async () => {
    const client = new MongoClient(process.env.TEST_DATABASE_URL!, { monitorCommands: true });
    const reads: Document[] = [];
    client.on("commandStarted", ({ command }) => {
      if (command.find === "durable_objects") reads.push(command);
    });
    const native = client.db("durable_objects_test_" + crypto.randomUUID().replaceAll("-", ""));
    const service = new DurableObjectsService({ native } as Database);
    const owner = JSON.stringify(["tenant", "project"]);
    const other = JSON.stringify(["tenant", "other"]);
    const put = (id: string, value: unknown, version: number) =>
      service.put(owner, "work", id, { value, expectedVersion: version });
    try {
      await ensureDurableObjectIndexes(native);
      expect((await service.delete(owner, "work", "missing", 0)).version).toBe(0);
      expect(await native.collection("durable_objects").countDocuments()).toBe(0);
      expect(await service.get(owner, "work", "a")).toMatchObject({
        exists: false,
        value: null,
        version: 0,
      });
      for (const version of [0, 1]) {
        const writes = await Promise.allSettled(
          Array.from({ length: 10 }, (_, n) => put("a", n, version)),
        );
        expect(writes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const conflicts = writes.filter((r) => r.status === "rejected");
        expect(conflicts).toHaveLength(9);
        expect(conflicts.every((result) => result.reason.getStatus() === 409)).toBe(true);
      }
      const deleted = await service.delete(owner, "work", "a", "2");
      expect(deleted).toMatchObject({ exists: false, value: null, version: 3 });
      await expect(put("a", "stale create", 0)).rejects.toThrow("version changed");
      await expect(service.delete(owner, "work", "a", 1)).rejects.toThrow("version changed");
      expect(await put("a", null, 3)).toMatchObject({ exists: true, value: null, version: 4 });
      expect((await service.get(other, "work", "a")).version).toBe(0);
      expect((await service.get(owner, "other", "a")).version).toBe(0);
      await service.put(other, "work", "a", { value: "private", expectedVersion: 0 });
      await put("b", false, 0);
      await service.delete(owner, "work", "b", 1);
      await put("z", 0, 0);
      const page = await service.list(owner, "work", undefined, "1");
      expect(page.items.map((row) => row.id)).toEqual(["a"]);
      expect(page.items[0]).not.toHaveProperty("value");
      expect(page.nextCursor).toBe("a");
      const last = await service.list(owner, "work", page.nextCursor!, 1);
      expect(last.items.map((row) => row.id)).toEqual(["z"]);
      expect(last.nextCursor).toBeNull();
      const lists = reads.filter((command) => command.sort);
      expect(lists).toHaveLength(2);
      for (const { filter, projection, sort, limit } of lists) {
        const plan = await native
          .collection("durable_objects")
          .find(filter, { projection })
          .sort(sort)
          .limit(limit)
          .explain("executionStats");
        expect(plan.executionStats.nReturned).toBeGreaterThan(0);
        expect(plan.executionStats.totalKeysExamined).toBeGreaterThan(0);
        expect(plan.executionStats.totalDocsExamined).toBe(0);
      }
      expect(reads.every((command) => command.readConcern?.level === "majority")).toBe(true);
      expect((await service.get(other, "work", "a")).value).toBe("private");

      expect(() => put("x", "é".repeat(131072), 0)).toThrow("256 KiB");
      let nested: unknown = true;
      for (let depth = 0; depth < 65; depth++) nested = [nested];
      expect(() => put("x", nested, 0)).toThrow("64 levels");
      expect(() => put("x", { data: Infinity }, 0)).toThrow("JSON");
      await expect(put("x", {}, -1)).rejects.toThrow("expectedVersion");
      await expect(service.list(owner, "work", undefined, 101)).rejects.toThrow("limit");
      await expect(service.get(owner, "..", "a")).rejects.toThrow("namespace");
      await expect(service.get(owner, "work", "a/b")).rejects.toThrow("id");
    } finally {
      try {
        await native.dropDatabase();
      } finally {
        await client.close();
      }
    }
  });
});
