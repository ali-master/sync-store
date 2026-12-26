import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BSON, Long, MongoClient, type Db, type Document } from "mongodb";
import mongo from "@prisma/orm-mongo/runtime";
import { contractFromJson } from "@prisma/orm-mongo/static";
import type { Contract } from "../../src/modules/db/contract.d";
import contract from "../../src/modules/db/contract.json";

// Run with TEST_MIGRATION_DATABASE_URL pointing to a test replica set. Every case creates its own
// randomly named database. LEGACY_PRISMA_API_DIR can supply a preinstalled legacy apps/api tree.
const connection = process.env.TEST_MIGRATION_DATABASE_URL;
const source = "cd406dfdaa1a34b05533afb9d38dd51134e444a8";
const root = resolve(import.meta.dir, "../../../..");
const api = join(root, "apps/api");
const oldFiles = [
  "prisma.config.ts",
  "prisma/migrations",
  "src/modules/db/contract.prisma",
  "src/modules/db/contract.json",
];
const oldDeps = { prisma: "8.0.0-rc.29", "@prisma/orm-mongo": "8.0.0-rc.22" };
const oldStages = [
  "20261025T0717_mongodb_initial",
  "20261025T1111_atomic_outbox",
  "20261025T1152_quota_windows",
  "20261025T1530_tenant_versioning",
  "20261025T1552_tenant_query_indexes",
];
const markerCollection = "prisma_signatures";
const legacyCollection = "_prisma_migrations";
const lockCollection = "sync_store_migration_locks";
const fixedDate = new Date("2025-03-17T05:11:12.345Z");
const bigTimestamp = 9_007_199_254_740_993n;

function command(args: string[], cwd: string, url?: string, success = true) {
  const run = spawnSync(args[0], args.slice(1), {
    cwd,
    env: { ...process.env, CI: "1", ...(url ? { DATABASE_URL: url } : {}) },
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  const output = (run.stdout + run.stderr).replace(
    /mongodb(?:\+srv)?:\/\/[^\s"']+/g,
    "<mongo-url>",
  );
  if (run.status === null || (run.status === 0) !== success)
    throw new Error(`${args.slice(0, 4).join(" ")} exited ${run.status}: ${output.slice(-8000)}`);
  return output;
}

function deploy(url: string, success = true) {
  return command([process.execPath, "run", "--cwd", "apps/api", "db:deploy"], root, url, success);
}

function preview(url: string) {
  return command([process.execPath, "run", "--cwd", "apps/api", "db:deploy", "--show"], root, url);
}

async function prepareOldApi(directory: string) {
  const path = join(directory, "apps/api");
  await mkdir(path, { recursive: true });
  const external = process.env.LEGACY_PRISMA_API_DIR;
  if (external) {
    for (const file of oldFiles) {
      await cp(join(external, file), join(path, file), { recursive: true });
    }
    await symlink(resolve(external, "node_modules"), join(path, "node_modules"), "dir");
  } else {
    const archive = join(directory, "legacy.tar");
    command(
      ["git", "archive", "-o", archive, source, ...oldFiles.map((file) => "apps/api/" + file)],
      root,
    );
    command(["tar", "-xf", archive], directory);
  }
  await writeFile(
    join(path, "package.json"),
    JSON.stringify({ private: true, dependencies: oldDeps }),
  );
  if (!external) command([process.execPath, "install", "--ignore-scripts"], path);
  for (const [pkg, version] of Object.entries(oldDeps)) {
    const actual = JSON.parse(
      await readFile(join(path, "node_modules", pkg, "package.json"), "utf8"),
    );
    expect(actual.version).toBe(version);
  }
  const directories = await readdir(join(path, "prisma/migrations/app"));
  expect(directories.filter((entry) => entry !== "refs").sort()).toEqual(oldStages);
  return path;
}

function oldMigrate(path: string, url: string, stage: string) {
  command([process.execPath, "--bun", "prisma", "db", "migrate", "--to", stage], path, url);
}

async function marker(db: Db) {
  const read = (name: string) =>
    db
      .collection<{ _id: string; storageHash: string }>(name)
      .findOne(
        { _id: "app" },
        { projection: { storageHash: 1, profileHash: 1, invariants: 1, updatedAt: 1 } },
      );
  return (await read(markerCollection)) ?? read(legacyCollection);
}

async function ledger(db: Db) {
  // Prisma splits receipts from signatures and removes the legacy type and edgeId.
  const current = await db.listCollections({ name: "prisma_ledger" }).hasNext();
  const rows = await db
    .collection(current ? "prisma_ledger" : legacyCollection)
    .find(current ? { space: "app" } : { type: "ledger", space: "app" }, {
      promoteValues: false,
      projection: { type: 0, edgeId: 0 },
    })
    .sort({ _id: 1 })
    .toArray();
  return rows.map((row) => BSON.EJSON.stringify(row, { relaxed: false }));
}

async function seedData(db: Db) {
  await db.collection<Document & { _id: string }>("sync_storage_items").insertOne({
    _id: "existing-item",
    userId: "tenant:acme:customer",
    instanceId: "legacy-server",
    key: "preferences",
    value: '{"locale":"fa","active":false}',
    version: 3,
    priority: 1,
    size: 30,
    isDeleted: false,
    timestamp: Long.fromBigInt(bigTimestamp),
    lastModified: fixedDate,
  });
  // The admin API created projects natively before the tenant-versioning migration managed them.
  const managedProjects = await db.listCollections({ name: "projects" }).hasNext();
  await db.collection<Document & { _id: string }>("projects").insertOne({
    _id: "acme-project",
    ...(managedProjects ? { tenantId: "acme" } : {}),
    name: "Existing project",
    createdAt: fixedDate,
  });
  // This native collection and TTL index are created by the application outside Prisma.
  await db.collection("storage_history").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection<Document & { _id: string }>("storage_history").insertOne({
    _id: "existing-history",
    version: 3,
    value: "kept",
    timestamp: Long.fromBigInt(bigTimestamp),
  });
}

async function catalog(db: Db) {
  const result = new Map<string, { uuid: string; indexes: string[] }>();
  for (const info of await db.listCollections().toArray()) {
    if (
      [
        markerCollection,
        legacyCollection,
        "prisma_ledger",
        "prisma_config",
        lockCollection,
      ].includes(info.name)
    )
      continue;
    const indexes = await db.collection(info.name).listIndexes().toArray();
    result.set(info.name, {
      uuid: BSON.EJSON.stringify(info.info?.uuid, { relaxed: false }),
      indexes: indexes.map((index) => BSON.EJSON.stringify(index, { relaxed: false })).sort(),
    });
  }
  return result;
}

async function records(db: Db) {
  const result: Record<string, string[]> = {};
  for (const name of ["sync_storage_items", "projects", "storage_history"]) {
    const rows = await db
      .collection(name)
      .find({}, { promoteValues: false })
      .sort({ _id: 1 })
      .toArray();
    result[name] = rows.map((row) => BSON.EJSON.stringify(row, { relaxed: false }));
  }
  return result;
}

async function checkApplicationRead(url: string, database: string) {
  const mongoClient = new MongoClient(url);
  const app = mongo({
    mongoClient,
    dbName: database,
    contract: contractFromJson<Contract>(contract),
  });
  try {
    const item = await app.orm.sync_storage_items.where({ id: "existing-item" }).first();
    expect(item?.timestamp).toBe(bigTimestamp);
    expect(item?.lastModified).toEqual(fixedDate);
    const project = await app.orm.projects.where({ id: "acme-project" }).first();
    expect(project?.name).toBe("Existing project");
    expect(project?.createdAt).toEqual(fixedDate);
  } finally {
    await app.close();
    await mongoClient.close();
  }
}

describe.skipIf(!connection)("Prisma Mongo migration upgrades", () => {
  let temporary: string;
  let oldApi: string;
  let client: MongoClient;
  const targetHash = contract.storage.storageHash;

  beforeAll(async () => {
    temporary = await mkdtemp(join(tmpdir(), "sync-store-legacy-"));
    oldApi = await prepareOldApi(temporary);
    client = await new MongoClient(connection!).connect();
  }, 180_000);
  afterAll(async () => {
    await client?.close();
    if (temporary) await rm(temporary, { recursive: true, force: true });
  });

  async function isolated(run: (db: Db, url: string) => Promise<void>) {
    const db = client.db("sync_migration_test_" + crypto.randomUUID().replaceAll("-", ""));
    // Keep multi-host replica addresses, SRV settings, and the original authentication database.
    const [, authority, query] = /^(mongodb(?:\+srv)?:\/\/[^/?#]+)(?:\/[^?#]*)?(\?[^#]*)?$/.exec(
      connection!,
    )!;
    const parameters = new URLSearchParams(query);
    if (client.options.credentials && !parameters.has("authSource"))
      parameters.set("authSource", client.options.credentials.source);
    const url = authority + "/" + db.databaseName + (parameters.size ? "?" + parameters : "");
    try {
      await run(db, url);
    } finally {
      await db.dropDatabase();
    }
  }

  test(
    "fresh install and second deploy reach the emitted signature without recreating collections",
    () =>
      isolated(async (db, url) => {
        expect(await db.listCollections().toArray()).toHaveLength(0);
        deploy(url);
        expect((await marker(db))?.storageHash).toBe(targetHash);
        expect(await db.listCollections({ name: markerCollection }).hasNext()).toBe(true);
        expect(preview(url)).toContain(targetHash.slice(0, 7));
        const after = await catalog(db);
        expect(after.has("projects")).toBe(true);
        expect(after.has("sync_storage_items")).toBe(true);
        const history = await ledger(db);
        expect(history.length).toBeGreaterThan(0);
        deploy(url);
        expect(await ledger(db)).toEqual(history);
        expect(await catalog(db)).toEqual(after);
        expect((await marker(db))?.storageHash).toBe(targetHash);
      }),
    120_000,
  );

  test(
    "a foreign active deployment lock remains intact",
    () =>
      isolated(async (db, url) => {
        oldMigrate(oldApi, url, oldStages[4]);
        await seedData(db);
        const locks = db.collection<Document & { _id: string }>(lockCollection);
        const lock = { _id: "prisma-deploy", owner: crypto.randomUUID(), startedAt: new Date() };
        await locks.insertOne(lock);
        const stored = await marker(db);
        const before = await catalog(db);
        const data = await records(db);
        expect(deploy(url, false)).toMatch(/lock|deployment already/i);
        expect(await locks.findOne({ _id: lock._id })).toEqual(lock);
        expect(await marker(db)).toEqual(stored);
        expect(await catalog(db)).toEqual(before);
        expect(await records(db)).toEqual(data);
      }),
    120_000,
  );

  for (const collection of [legacyCollection, markerCollection]) {
    test(
      `an unknown signature in ${collection} is refused without modification`,
      () =>
        isolated(async (db, url) => {
          if (collection === legacyCollection) oldMigrate(oldApi, url, oldStages[4]);
          else deploy(url);
          await seedData(db);
          const result = await db
            .collection<Document & { _id: string }>(collection)
            .updateOne({ _id: "app" }, { $set: { storageHash: "0".repeat(64) } });
          expect(result.matchedCount).toBe(1);
          const stored = await marker(db);
          const before = await catalog(db);
          const data = await records(db);
          expect(deploy(url, false)).toMatch(/unknown|signature|unrecognized/i);
          expect(await marker(db)).toEqual(stored);
          expect(await catalog(db)).toEqual(before);
          expect(await records(db)).toEqual(data);
        }),
      120_000,
    );
  }

  test(
    "legacy metadata with a recognized snapshot previews without re-signing",
    () =>
      isolated(async (db, url) => {
        oldMigrate(oldApi, url, oldStages[4]);
        const { to } = await Bun.file(
          join(api, "prisma/migrations/app", oldStages[4], "migration.json"),
        ).json();
        const snapshot = await Bun.file(
          join(api, "prisma/migrations/snapshots", to, "contract.json"),
        ).json();
        await db
          .collection<Document & { _id: string }>(legacyCollection)
          .updateOne(
            { _id: "app" },
            { $set: { storageHash: to, profileHash: snapshot.profileHash } },
          );
        const stored = await marker(db);
        expect(preview(url)).toContain(to);
        expect(await marker(db)).toEqual(stored);
        expect(await db.listCollections({ name: markerCollection }).hasNext()).toBe(false);
        deploy(url);
        expect((await marker(db))?.storageHash).toBe(targetHash);
      }),
    120_000,
  );

  test(
    "unrelated records in legacy metadata block conversion",
    () =>
      isolated(async (db, url) => {
        oldMigrate(oldApi, url, oldStages[4]);
        const metadata = db.collection(legacyCollection);
        const { insertedId } = await metadata.insertOne({ custom: true });
        expect(deploy(url, false)).toMatch(/unrecognized records/i);
        expect(await metadata.findOne({ _id: insertedId })).toMatchObject({ custom: true });
      }),
    120_000,
  );

  for (const stage of oldStages) {
    test(
      `upgrade and repeat from ${stage}`,
      () =>
        isolated(async (db, url) => {
          oldMigrate(oldApi, url, stage);
          const legacy = JSON.parse(
            await readFile(join(oldApi, "prisma/migrations/app", stage, "migration.json"), "utf8"),
          );
          const legacyMarker = await marker(db);
          expect(legacyMarker?.storageHash).toBe(legacy.to);
          await seedData(db);
          const originalCatalog = await catalog(db);
          const originalRecords = await records(db);
          const legacyHistory = await ledger(db);
          expect(legacyHistory).toHaveLength(oldStages.indexOf(stage) + 1);
          expect(preview(url)).toContain(stage);
          expect(await marker(db)).toEqual(legacyMarker);
          expect(await ledger(db)).toEqual(legacyHistory);
          expect(await catalog(db)).toEqual(originalCatalog);
          expect(await records(db)).toEqual(originalRecords);
          expect(await db.listCollections({ name: lockCollection }).hasNext()).toBe(false);
          deploy(url);
          expect((await marker(db))?.storageHash).toBe(targetHash);
          const upgraded = await catalog(db);
          const upgradedHistory = await ledger(db);
          expect(upgradedHistory).toEqual(expect.arrayContaining(legacyHistory));
          for (const [name, before] of originalCatalog) {
            expect(upgraded.get(name)?.uuid).toBe(before.uuid);
            expect(upgraded.get(name)?.indexes).toEqual(expect.arrayContaining(before.indexes));
          }
          expect(await records(db)).toEqual(originalRecords);
          const item = await db.collection("sync_storage_items").findOne({}, { useBigInt64: true });
          expect(item!.timestamp).toBe(bigTimestamp);
          expect(item!.lastModified).toEqual(fixedDate);
          await checkApplicationRead(url, db.databaseName);
          expect(originalRecords.projects).toHaveLength(1);
          deploy(url);
          expect(await ledger(db)).toEqual(upgradedHistory);
          expect(await catalog(db)).toEqual(upgraded);
          expect(await records(db)).toEqual(originalRecords);
          expect((await marker(db))?.storageHash).toBe(targetHash);
        }),
      120_000,
    );
  }

  test(
    "deployment resumes after an intermediate stage has been re-signed",
    () =>
      isolated(async (db, url) => {
        const stage = oldStages[2];
        oldMigrate(oldApi, url, stage);
        await seedData(db);
        const data = await records(db);
        const history = await ledger(db);
        const bundle = JSON.parse(
          await readFile(join(api, "prisma/migrations/app", stage, "migration.json"), "utf8"),
        );
        command(
          [process.execPath, "--bun", "prisma", "db", "sign", bundle.to, "--no-advance-ref"],
          api,
          url,
        );
        expect((await marker(db))?.storageHash).toBe(bundle.to);
        deploy(url);
        expect((await marker(db))?.storageHash).toBe(targetHash);
        expect(await records(db)).toEqual(data);
        expect(await ledger(db)).toEqual(expect.arrayContaining(history));
      }),
    120_000,
  );

  test(
    "a signed but physically drifted database is refused before re-signing",
    () =>
      isolated(async (db, url) => {
        oldMigrate(oldApi, url, oldStages[4]);
        await seedData(db);
        const stored = await marker(db);
        const history = await ledger(db);
        const items = db.collection("sync_storage_items");
        const index = (await items.indexes()).find(
          ({ key }) => key.userId === 1 && key.isDeleted === 1 && key.key === 1,
        );
        expect(index?.name).toBeTruthy();
        await items.dropIndex(index!.name!);
        const before = await catalog(db);
        const data = await records(db);
        expect(deploy(url, false)).toMatch(/index|drift/i);
        expect(await marker(db)).toEqual(stored);
        expect(await ledger(db)).toEqual(history);
        expect(await catalog(db)).toEqual(before);
        expect(await records(db)).toEqual(data);
      }),
    120_000,
  );

  test(
    "an unsigned database containing application data is refused without modification",
    () =>
      isolated(async (db, url) => {
        await seedData(db);
        const before = await catalog(db);
        const data = await records(db);
        expect(deploy(url, false)).toMatch(/unsigned/i);
        expect(await marker(db)).toBeNull();
        expect(await catalog(db)).toEqual(before);
        expect(await records(db)).toEqual(data);
      }),
    120_000,
  );
});
