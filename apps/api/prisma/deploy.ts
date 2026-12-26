import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { MongoClient, MongoServerError, type Db } from "mongodb";
import contract from "../src/modules/db/contract.json";
import legacyHashes from "./legacy-storage-hashes.json";

const apiRoot = resolve(import.meta.dir, "..");
const legacy = new Map(Object.entries(legacyHashes));
// Every checked-in rc.22 Mongo snapshot uses this profile.
const legacyProfile = "251b3ce23f6c9f561892e7c1af9d2cc941a13d64ba1aa7226b90036b09568cc3";
const lockId = "prisma-deploy";
type Signature = { _id: string; storageHash?: string; profileHash?: string };

// Read only the identity, which can share a collection with large migration receipts.
async function previousStage(db: Db) {
  const legacyMetadata = db.collection<Signature>("_prisma_migrations");
  const signatures = db.collection<Signature>("prisma_signatures");
  const options = { projection: { storageHash: 1, profileHash: 1 } };
  const current = await signatures.findOne({ _id: "app" }, options);
  const marker = current ?? (await legacyMetadata.findOne({ _id: "app" }, options));
  // Prisma drops the old collection after copying its metadata.
  if (
    !current &&
    (await legacyMetadata.findOne(
      { _id: { $ne: "app" }, $nor: [{ type: "ledger", space: "app", edgeId: { $exists: true } }] },
      { projection: { _id: 1 } },
    ))
  )
    throw new Error("Unrecognized records in _prisma_migrations. Inspect them before upgrading.");
  if (!marker) {
    const names = Object.keys(contract.storage.namespaces.unbound.entries.collection);
    const managedCollection = await db
      .listCollections({ name: { $in: names } }, { nameOnly: true })
      .hasNext();
    const receipt =
      (await db
        .collection("prisma_ledger")
        .findOne({ space: "app" }, { projection: { _id: 1 } })) ??
      (await legacyMetadata.findOne({ type: "ledger", space: "app" }, { projection: { _id: 1 } }));
    if (managedCollection || receipt)
      throw new Error(
        "Unsigned database contains Sync Store collections or migration receipts. Inspect the database and verify the matching historical stage before adoption (see the deployment guide).",
      );
    return;
  }
  const hash = marker.storageHash;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash))
    throw new Error(
      "Invalid Prisma application signature. Check the database and migration history.",
    );
  const old = legacy.get(hash);
  if (old) {
    if (marker.profileHash !== legacyProfile)
      throw new Error("Unrecognized legacy Prisma profile. Refusing to replace its signature.");
    return { old, previewHash: old.storageHash };
  }
  const snapshot = Bun.file(resolve(apiRoot, "prisma/migrations/snapshots", hash, "contract.json"));
  if (!(await snapshot.exists())) throw new Error("Unknown Prisma storage signature: " + hash);
  const known = await snapshot.json();
  if (known.storage.storageHash !== hash || known.profileHash !== marker.profileHash)
    throw new Error("Prisma profile or storage signature differs from its checked-in snapshot.");
  return { old: undefined, previewHash: current ? undefined : hash };
}

async function deploy() {
  const { values } = parseArgs({
    options: {
      db: { type: "string" },
      show: { type: "boolean" },
      help: { type: "boolean" },
      "no-advance-ref": { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: bun run db:deploy [--db <url>] [--show] [--no-advance-ref]\nDefaults to DATABASE_URL. --show previews the route without writing to MongoDB.",
    );
    return;
  }
  const url = values.db ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to the MongoDB database to migrate.");
  const client = new MongoClient(url, {
    readPreference: "primary",
    readConcern: { level: "majority" },
    writeConcern: { w: "majority" },
    serverSelectionTimeoutMS: 10_000,
  });
  const db = client.db();
  const locks = db.collection<{ _id: string; owner: string; startedAt: Date }>(
    "sync_store_migration_locks",
  );
  const owner = randomUUID();
  let locked = false;
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  // Let an active child finish before another deploy can acquire this database's lock.
  const prisma = async (...args: string[]) => {
    if (stopping) throw new Error("Migration deployment interrupted.");
    const child = Bun.spawn([process.execPath, "--bun", "prisma", ...args], {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: url },
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    });
    const code = await child.exited;
    if (code !== 0)
      throw new Error("Prisma " + args.slice(0, 2).join(" ") + " failed (exit " + code + ").");
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    await client.connect();
    if (!values.show) {
      try {
        await locks.insertOne({ _id: lockId, owner, startedAt: new Date() });
        locked = true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000)
          throw new Error(
            "A migration deployment holds the database lock. Wait for it to finish. For an abandoned lock, follow the ownership check in the deployment guide.",
            { cause: error },
          );
        throw error;
      }
    }
    const { old, previewHash } = (await previousStage(db)) ?? {};
    if (old) {
      // A stage name can move if a migration bundle is edited. Bind the verified signature to the reviewed hash.
      const bundle = JSON.parse(
        await readFile(
          resolve(apiRoot, "prisma/migrations/app", old.migration, "migration.json"),
          "utf8",
        ),
      );
      if (bundle.to !== old.storageHash)
        throw new Error("Legacy migration mapping differs from the checked-in history.");
      console.log(
        (values.show ? "Would verify the schema and sign " : "Verifying the schema and signing ") +
          old.migration,
      );
      if (!values.show) await prisma("db", "sign", old.storageHash, "--no-advance-ref");
    }
    if (values.show && previewHash) {
      // Prisma dry runs require upgraded metadata. Validate the route without writing.
      console.log("Preview from historical stage " + previewHash);
      await import("./check-migration-path");
      await prisma("migration", "graph", "--space", "app");
      return;
    }
    const preview = values.show ? ["--dry-run"] : [];
    await prisma("db", "migrate", "--to", "@contract", "--no-advance-ref", ...preview);
    if (!values.show) await prisma("db", "verify");
  } finally {
    try {
      if (locked) await locks.deleteOne({ _id: lockId, owner });
    } finally {
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
      await client.close();
    }
  }
}

await deploy().catch((error) => {
  console.error(error instanceof Error ? error.message : "Migration deployment failed");
  process.exitCode = 1;
});
