import "reflect-metadata";
import { expect, test, spyOn } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { Database } from "../../src/modules/db/db.client";
import { installValueKeys } from "../../src/modules/db/value-cipher";
import { SyncStorageRepository } from "../../src/domains/sync-storage/repositories/sync-storage.repository";
import { VersioningService } from "../../src/domains/sync-storage/services/versioning.service";
import { projectUser } from "../../src/domains/sync-storage/services/access-policy";
import { KvService } from "../../src/domains/kv/kv.service";
import { DurableObjectsService } from "../../src/domains/durable-objects/durable-objects.service";
import {
  backupPermissions,
  backupTenant,
  backupProject,
} from "../../src/domains/project-backups/backup-access";
import { ProjectBackupsService } from "../../src/domains/project-backups/project-backups.service";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "project archives authenticate ownership, preserve a common snapshot and restore each branch into one new encrypted project",
  (done) => {
    exercise().then(() => done(), done);
  },
  30000,
);
async function exercise() {
  const prior = process.env.DATABASE_URL,
    backup = process.env.PROJECT_BACKUP_SECRET;
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.PROJECT_BACKUP_SECRET = randomBytes(32).toString("hex");
  const db = new Database();
  if (prior === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prior;
  const repo = new SyncStorageRepository(db),
    versions = new VersioningService(db, repo),
    kv = new KvService(db),
    objects = new DurableObjectsService(db),
    backups = new ProjectBackupsService(db);
  const scope = { actor: randomUUID(), tenant: randomUUID() },
    project = randomUUID(),
    owner = JSON.stringify([scope.tenant, project]);
  const user = projectUser(project, "alice", scope.tenant);
  const put = (userId: string, key: string, value: unknown) =>
    repo.upsert({
      userId,
      key,
      value,
      version: 1,
      timestamp: Date.now(),
      lastModified: new Date(),
      instanceId: "qa",
    });
  const stage = async (data: string, tenant = scope.tenant) => {
    const actor = { ...scope, tenant };
    const upload = await backups.begin(actor, data.length);
    for (let i = 0, part = 0; i < data.length; i += upload.partSize, part++)
      await backups.upload(actor, upload.id, part, data.slice(i, i + upload.partSize));
    return backups.preview(actor, upload.id);
  };
  try {
    await db.onModuleInit();
    await versions.onModuleInit();
    await backups.onModuleInit();
    await db.orm.projects.create({
      id: project,
      tenantId: scope.tenant,
      name: "Source",
      createdAt: new Date(),
    });
    await put(user, "live", "main");
    const head = (await versions.branches(user))[0].head;
    await versions.fork(user, { name: "qa/branch", commitId: head });
    await put(projectUser(project, "alice", scope.tenant, "qa/branch"), "live", "branch");
    await put(user, "gone", "delete");
    await repo.delete(user, "gone");
    await put(projectUser("default", "foreign", scope.tenant), "outside", "secret");
    await kv.put(owner, "flags", "permanent", { value: { active: true } });
    await kv.put(owner, "flags", "soon", { value: 0, ttlSeconds: 60 });
    await objects.put(owner, "jobs", "active", { value: 123, expectedVersion: 0 });
    await objects.put(owner, "jobs", "gone", { value: false, expectedVersion: 0 });
    await objects.delete(owner, "jobs", "gone", 1);
    await put(user, "multipart", "x".repeat(420_000));
    // Delay the KV cursor until an independent writer has committed, after the snapshot's Sync read.
    const realCollection = db.native.collection.bind(db.native);
    const hook = spyOn(db.native, "collection").mockImplementation(((name: string, opts: any) => {
      const collection = realCollection(name, opts);
      if (name === "kv_entries") {
        const original = collection.find.bind(collection);
        collection.find = ((filter: any, options: any) => {
          const cursor = original(filter, options);
          if (options?.session) {
            const iterate = cursor[Symbol.asyncIterator].bind(cursor);
            cursor[Symbol.asyncIterator] = async function* () {
              await realCollection("kv_entries").updateOne(
                { owner, key: "permanent" },
                { $set: { json: "false" } },
              );
              yield* { [Symbol.asyncIterator]: iterate };
            };
          }
          return cursor;
        }) as typeof collection.find;
      }
      return collection;
    }) as typeof db.native.collection);
    let snap;
    try {
      snap = await backups.export(scope, project);
    } finally {
      hook.mockRestore();
    }
    expect((await kv.get(owner, "flags", "permanent")).value).toBe(false);
    expect(snap.archive.length).toBeGreaterThan(512 * 1024);
    expect(snap.summary).toMatchObject({
      sync: 4,
      deletedSync: 1,
      branches: 2,
      kv: 2,
      objects: 2,
      deletedObjects: 1,
    });
    await put(user, "live", "changed-after-backup");
    await kv.remove(owner, "flags", "permanent");
    await expect(stage(snap.archive, randomUUID())).rejects.toThrow("different tenant");
    await expect(
      stage((snap.archive[0] === "A" ? "B" : "A") + snap.archive.slice(1)),
    ).rejects.toThrow("Invalid archive");
    const ready = await stage(snap.archive);
    const preview = await backups.inspect(scope, ready.id, "sync", 0);
    expect(preview.items.some((row) => row.key === "live" && row.branch === "qa/branch")).toBe(
      true,
    );
    expect(preview.items.some((row) => Object.hasOwn(row, "value"))).toBe(false);
    await expect(
      backups.restore({ ...scope, actor: "foreign" }, ready.id, "Stolen"),
    ).rejects.toThrow("unavailable");
    expect(await db.native.collection("projects").countDocuments({ tenantId: scope.tenant })).toBe(
      1,
    );
    const dataKey = randomBytes(32);
    const loadTenantKey = () =>
      installValueKeys(
        { [scope.tenant]: { active: "v1", keys: { v1: { keyArn: "qa-kms", wrapped: "AQ==" } } } },
        async () => Buffer.from(dataKey),
      );
    await loadTenantKey();
    const [target, retry] = await Promise.all([
      backups.restore(scope, ready.id, "Restored"),
      backups.restore(scope, ready.id, "Restored"),
    ]);
    expect(target).toEqual(retry);
    expect(target.projectId).not.toBe(project);
    await expect(backups.restore(scope, ready.id, "Another")).rejects.toThrow("already restored");
    const restored = projectUser(target.projectId, "alice", scope.tenant),
      targetOwner = JSON.stringify([scope.tenant, target.projectId]);
    expect((await repo.findByKey(restored, "live"))?.value).toBe("main");
    expect(
      (
        await repo.findByKey(
          projectUser(target.projectId, "alice", scope.tenant, "qa/branch"),
          "live",
        )
      )?.value,
    ).toBe("branch");
    expect(await repo.findByKey(restored, "gone")).toBeNull();
    expect((await versions.branches(restored)).map((r) => r.name).sort()).toEqual([
      "main",
      "qa/branch",
    ]);
    expect((await versions.commits(restored))[0].message).toBe("Restored project archive");
    expect((await kv.get(targetOwner, "flags", "permanent")).value).toEqual({ active: true });
    expect((await kv.get(targetOwner, "flags", "soon")).expiresAt).toBe(
      (await kv.get(owner, "flags", "soon")).expiresAt,
    );
    expect(await objects.get(targetOwner, "jobs", "gone")).toMatchObject({
      version: 2,
      exists: false,
      value: null,
    });
    expect((await objects.get(targetOwner, "jobs", "active")).value).toBe(123);
    const raw = await db.native
      .collection("kv_entries")
      .findOne({ owner: targetOwner, key: "permanent" });
    expect(raw?.json).toStartWith("ssenc1.");
    expect((await repo.findByKey(user, "live"))?.value).toBe("changed-after-backup");
    const encryptedArchive = await backups.export(scope, target.projectId);
    expect(encryptedArchive.summary.sync).toBe(4);
    const encryptedStage = await stage(encryptedArchive.archive);
    await installValueKeys({}, async () => Buffer.from(dataKey));
    await expect(backups.restore(scope, encryptedStage.id, "Encrypted copy")).rejects.toThrow(
      "tenant data keys",
    );
    expect(await db.native.collection("projects").countDocuments({ tenantId: scope.tenant })).toBe(
      2,
    );
    await loadTenantKey();
    const copied = await backups.restore(scope, encryptedStage.id, "Encrypted copy");
    expect(
      (await kv.get(JSON.stringify([scope.tenant, copied.projectId]), "flags", "permanent")).value,
    ).toEqual({ active: true });
  } finally {
    await installValueKeys({}, async () => randomBytes(32));
    if (backup === undefined) delete process.env.PROJECT_BACKUP_SECRET;
    else process.env.PROJECT_BACKUP_SECRET = backup;
    await db.onApplicationShutdown();
  }
}

test("project-bound readers may export their project and restricted administrators cannot restore", async () => {
  const principal = {
    apiKey: {
      id: "reader",
      tenantId: null,
      canRead: true,
      canWrite: false,
      allowedMethods: '["GET"]',
    },
    access: { projectId: "mine", readPrefixes: [], writePrefixes: [] },
  };
  expect(backupPermissions(principal)).toMatchObject({
    canExport: true,
    canRestore: false,
    canSelectTenant: false,
    canSelectProject: false,
  });
  expect(() => backupProject(principal, "another")).toThrow("outside");
  expect(() => backupTenant(principal, "other", false)).toThrow("outside");
  expect(() => backupTenant(principal, undefined, true)).toThrow("permission");
  expect(() =>
    backupPermissions({
      ...principal,
      access: { ...principal.access, readPrefixes: ["public/"] },
    }),
  ).toThrow();
});
