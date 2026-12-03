// TEST_DATABASE_URL must point to a MongoDB replica set. Each run uses its own temporary database.
import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { MongoClient } from "mongodb";
import { SetItemCommand } from "../../src/domains/sync-storage/commands/impl/set-item.command";
import { SetItemHandler } from "../../src/domains/sync-storage/commands/handlers/set-item.handler";
import { SyncStorageRepository } from "../../src/domains/sync-storage/repositories/sync-storage.repository";
import { ConflictResolutionService } from "../../src/domains/sync-storage/services/conflict-resolution.service";
import type { Database } from "../../src/modules/db";

const uri = process.env.TEST_DATABASE_URL;
if (!uri) throw new Error("Set TEST_DATABASE_URL to a test replica set URI");
Logger.overrideLogger(false);
const client = new MongoClient(uri, { monitorCommands: true });
const native = client.db(`sync_overwrite_${crypto.randomUUID().replaceAll("-", "")}`);
const database = { client, native } as Database;
const handler = new SetItemHandler(
  new SyncStorageRepository(database),
  new ConflictResolutionService(database),
);
const samples = 30;
let reads = 0;
let returnedEvents = 0;
client.on("commandStarted", ({ command }) => {
  if (command.find === "sync_storage_items") reads++;
});
client.on("commandSucceeded", ({ reply }) => {
  for (const document of reply.cursor?.firstBatch ?? [])
    returnedEvents += document.outbox?.length ?? 0;
  returnedEvents += reply.value?.outbox?.length ?? 0;
});

try {
  await native
    .collection("sync_storage_items")
    .createIndex({ userId: 1, key: 1 }, { unique: true });
  // The publisher is idle, so the pending outbox grows by one event per overwrite.
  for (const fields of [32, 2048]) {
    const key = `fields-${fields}`;
    const value = Object.fromEntries(Array.from({ length: fields }, (_, i) => [`field${i}`, i]));
    const write = (sequence: number) =>
      handler.execute(new SetItemCommand("bench", "writer", key, { ...value, sequence }));
    for (let i = 0; i < 10; i++) await write(i);
    reads = 0;
    returnedEvents = 0;
    const times: number[] = [];
    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      await write(i + 10);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        fields,
        samples,
        readsPerOverwrite: reads / samples,
        returnedOutboxEvents: returnedEvents,
        p50Ms: Number(times[Math.ceil(samples * 0.5) - 1].toFixed(2)),
        p95Ms: Number(times[Math.ceil(samples * 0.95) - 1].toFixed(2)),
      }),
    );
  }
} finally {
  try {
    await native.dropDatabase();
  } finally {
    await client.close();
  }
}
