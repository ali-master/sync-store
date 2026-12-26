import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  OnModuleInit,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { BSON, type Document } from "mongodb";
import { Database, InjectDatabase } from "../../modules/db";
import { openValue, sealValue } from "../../modules/db/value-cipher";
import { projectUser, versionScope } from "../sync-storage/services/access-policy";
import { appendCommit } from "../sync-storage/repositories/version-store";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import {
  archiveLimit,
  openArchive,
  sealArchive,
  rowLimit,
  summary,
  maxEncodedLength,
  uploadPartSize,
  type Archive,
} from "./archive";

type Scope = { actor: string; tenant: string | null };
type Upload = {
  _id: string;
  actor: string;
  tenant: string | null;
  expiresAt: Date;
  length: number;
  parts: Record<string, string>;
};
type Preview = {
  _id: string;
  actor: string;
  tenant: string | null;
  expiresAt: Date;
  archive: string;
  target: string;
  restoredName?: string;
};

const lifetime = 60 * 60 * 1000;
const typed = (db: Database, collection: string) =>
  db.native.collection<Document & { _id: string }>(collection);

function scopeMatch(tenant: string | null, project: string) {
  const scope = tenant ? "tenant:" + tenant + ":" : "";
  const selection =
    project === "default" ? "(?!(?:branch|tenant|project):)" : 'project:\\["' + project + '",';
  return new RegExp("^" + scope + "(?:branch:[a-zA-Z0-9._/-]+:)?" + selection);
}

function decodeIdentity(internal: string, tenant: string | null, project: string) {
  const { owner, branch } = versionScope(internal);
  const local = owner.slice(tenant ? ("tenant:" + tenant + ":").length : 0);
  const user = project === "default" ? local : JSON.parse(local.slice("project:".length))[1];
  if (
    typeof user !== "string" ||
    projectUser(project, user, tenant ?? "default", branch) !== internal
  )
    throw new BadRequestException("Invalid identity in project data");
  return { user, branch };
}

function restoreFields(row: Document, tenant: string, fields: string[]) {
  const restored = { ...row };
  for (const field of fields) {
    if (typeof row[field] !== "string") continue;
    try {
      restored[field] = sealValue(tenant, openValue(tenant, row[field]));
    } catch {
      throw new BadRequestException(
        "The destination cannot open a value with its tenant data keys",
      );
    }
  }
  return restored;
}

@Injectable()
export class ProjectBackupsService implements OnModuleInit {
  constructor(@InjectDatabase() private readonly db: Database) {}
  private get uploads() {
    return this.db.native.collection<Upload>("project_backup_uploads");
  }
  private get previews() {
    return this.db.native.collection<Preview>("project_backup_previews");
  }

  async onModuleInit() {
    await Promise.all([
      this.uploads.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.previews.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }

  async historical(scope: Scope, project: string, at: Date) {
    if (!Number.isFinite(+at) || +at >= Date.now() || at.getUTCMilliseconds() || +at < 0)
      throw new BadRequestException("Use a past whole UTC second");
    try {
      const { archive, summary } = await this.export(scope, project, at);
      const id = randomUUID(),
        expiresAt = new Date(Date.now() + lifetime);
      await this.previews.insertOne({
        _id: id,
        ...scope,
        archive,
        expiresAt,
        target: randomUUID(),
      });
      return { id, expiresAt, ...summary };
    } catch (error) {
      if ([239, 246, 50, 286].includes((error as { code?: number }).code ?? 0))
        throw new BadRequestException("Snapshot unavailable at the requested time");
      throw error;
    }
  }
  async export(scope: Scope, project: string, at?: Date) {
    if (typeof project !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(project))
      throw new BadRequestException("Invalid project");
    const collect = async () => {
      const session = mutationSession.getStore();
      if (
        project !== "default" &&
        !(await typed(this.db, "projects").findOne(
          { _id: project, tenantId: scope.tenant },
          { session },
        ))
      )
        throw new NotFoundException("Project not found");
      const data: Archive = {
        tenant: scope.tenant,
        project,
        createdAt: at ?? new Date(),
        sync: [],
        branches: [],
        kv: [],
        objects: [],
      };
      const owner = JSON.stringify([scope.tenant, project]);
      const match = scopeMatch(scope.tenant, project);
      const syncFields = Object.fromEntries(
        "userId instanceId key value metadata version timestamp lastModified isDeleted size compressionType encryptionType tags ttl priority"
          .split(" ")
          .map((k) => [k, 1]),
      );
      const sources = [
        ["sync", "sync_storage_items", { userId: match }, syncFields],
        ["branches", "version_branches", { owner: match }, { owner: 1, name: 1 }],
        [
          "kv",
          "kv_entries",
          { owner, expiresAt: { $gt: data.createdAt } },
          { namespace: 1, key: 1, json: 1, expiresAt: 1 },
        ],
        [
          "objects",
          "durable_objects",
          { owner },
          { namespace: 1, id: 1, value: 1, version: 1, exists: 1, updatedAt: 1 },
        ],
      ] as const;
      let rows = 0,
        bytes = 0;
      // MongoDB sessions require serial operations within a transaction.
      for (const [kind, collection, filter, fields] of sources) {
        const cursor = at
          ? this.db.native.runCursorCommand(
              {
                find: collection,
                filter,
                projection: { ...fields, _id: 0 },
                readConcern: {
                  level: "snapshot",
                  atClusterTime: new BSON.Timestamp({ t: Math.floor(+at / 1000), i: 0 }),
                },
                maxTimeMS: 12000,
              },
              { promoteLongs: false },
            )
          : this.db.native
              .collection(collection)
              .find(filter, { session, projection: { ...fields, _id: 0 }, promoteLongs: false });
        for await (const row of cursor) {
          if (++rows > rowLimit || (bytes += BSON.calculateObjectSize(row)) > archiveLimit)
            throw new PayloadTooLargeException("Project exceeds 4096 records or 8 MiB");
          if (kind === "sync") {
            Object.assign(row, decodeIdentity(row.userId, scope.tenant, project));
            delete row.userId;
          }
          if (kind === "branches") {
            row.user = decodeIdentity(row.owner, scope.tenant, project).user;
            delete row.owner;
          }
          data[kind].push(row);
        }
      }
      return data;
    };
    const data = at ? await collect() : await inMutation(this.db, collect);
    return { archive: sealArchive(data), summary: summary(data) };
  }

  async begin(scope: Scope, length: unknown) {
    if (
      typeof length !== "number" ||
      !Number.isSafeInteger(length) ||
      length < 45 ||
      length > maxEncodedLength
    )
      throw new BadRequestException("Invalid archive length");
    const id = randomUUID();
    await this.uploads.insertOne({
      _id: id,
      ...scope,
      length,
      parts: {},
      expiresAt: new Date(Date.now() + lifetime),
    });
    return { id, partSize: uploadPartSize };
  }

  async upload(scope: Scope, id: string, index: number, part: unknown) {
    const filter = { _id: id, ...scope, expiresAt: { $gt: new Date() } };
    const upload = await this.uploads.findOne(filter, { projection: { length: 1 } });
    if (!upload) throw new NotFoundException("Upload expired or unavailable");
    const remaining = upload.length - index * uploadPartSize;
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      remaining <= 0 ||
      typeof part !== "string" ||
      part.length !== Math.min(uploadPartSize, remaining) ||
      !/^[a-zA-Z0-9_-]+$/.test(part)
    )
      throw new BadRequestException("Invalid archive part");
    const field = "parts." + index;
    const updated = await this.uploads.updateOne(
      { ...filter, $or: [{ [field]: { $exists: false } }, { [field]: part }] },
      { $set: { [field]: part } },
    );
    if (!updated.matchedCount) throw new ConflictException("Archive part already differs");
    return { received: index };
  }

  async preview(scope: Scope, id: string) {
    return inMutation(this.db, async () => {
      const session = mutationSession.getStore();
      const filter = { _id: id, ...scope, expiresAt: { $gt: new Date() } };
      const ready = await this.previews.findOne(filter, { session });
      if (ready) return { id, expiresAt: ready.expiresAt, ...summary(openArchive(ready.archive)) };
      const upload = await this.uploads.findOne(filter, { session });
      if (!upload) throw new NotFoundException("Upload expired or unavailable");
      const n = Math.ceil(upload.length / uploadPartSize);
      const encoded = Array.from({ length: n }, (_, i) => upload.parts[String(i)] ?? "").join("");
      if (encoded.length !== upload.length) throw new BadRequestException("Upload is incomplete");
      const data = openArchive(encoded);
      if (data.tenant !== scope.tenant)
        throw new ForbiddenException("Archive belongs to a different tenant");
      const expiresAt = new Date(Date.now() + lifetime);
      await this.previews.insertOne(
        { _id: id, ...scope, expiresAt, archive: encoded, target: randomUUID() },
        { session },
      );
      await this.uploads.deleteOne(filter, { session });
      return { id, expiresAt, ...summary(data) };
    });
  }

  async inspect(scope: Scope, id: string, kind: string, offset: number) {
    if (
      !["sync", "kv", "objects", "branches"].includes(kind) ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new BadRequestException("Invalid preview page");
    const stage = await this.previews.findOne({
      _id: id,
      ...scope,
      expiresAt: { $gt: new Date() },
    });
    if (!stage) throw new NotFoundException("Preview expired or unavailable");
    const rows = openArchive(stage.archive)[kind as "sync" | "kv" | "objects" | "branches"];
    return {
      items: rows
        .slice(offset, offset + 50)
        .map((r) =>
          Object.fromEntries(
            [
              "key",
              "user",
              "branch",
              "namespace",
              "id",
              "name",
              "version",
              "exists",
              "isDeleted",
              "expiresAt",
            ]
              .filter((k) => r[k] !== undefined)
              .map((k) => [k, r[k]]),
          ),
        ),
      nextOffset: offset + 50 < rows.length ? offset + 50 : null,
    };
  }

  async restore(scope: Scope, id: string, name: unknown) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100)
      throw new BadRequestException("Enter a new project name of 1–100 characters");
    const projectName = name.trim();
    return inMutation(this.db, async () => {
      const session = mutationSession.getStore();
      const filter = { _id: id, ...scope, expiresAt: { $gt: new Date() } };
      const stage = await this.previews.findOne(filter, { session });
      if (!stage) throw new NotFoundException("Preview expired or unavailable");
      if (stage.restoredName && stage.restoredName !== projectName)
        throw new ConflictException("Preview already restored to a different name");
      if (stage.restoredName) return { projectId: stage.target, name: projectName };
      const data = openArchive(stage.archive);
      if (data.tenant !== scope.tenant)
        throw new ForbiddenException("Archive belongs to a different tenant");
      await this.previews.updateOne(filter, { $set: { restoredName: projectName } }, { session });
      const cipherTenant = scope.tenant ?? "default";
      const target = stage.target,
        owner = JSON.stringify([scope.tenant, target]),
        now = new Date();
      await typed(this.db, "projects").insertOne(
        { _id: target, tenantId: scope.tenant, name: projectName, createdAt: now },
        { session },
      );
      const heads = new Set<string>();
      const remember = (user: string, branch: string) => {
        const id = projectUser(target, user, scope.tenant ?? "default", branch);
        heads.add(id);
        return id;
      };
      for (const row of data.branches) remember(row.user, row.name);
      const sync = data.sync.map(({ user, branch, ...row }) => ({
        ...restoreFields(row, cipherTenant, ["value", "metadata"]),
        _id: randomUUID(),
        userId: remember(user, branch),
      }));
      if (sync.length) await typed(this.db, "sync_storage_items").insertMany(sync, { session });
      for (const internal of heads) {
        const { owner: branchOwner, branch } = versionScope(internal);
        await typed(this.db, "version_branches").insertOne(
          {
            _id: JSON.stringify([branchOwner, branch]),
            owner: branchOwner,
            name: branch,
            head: null,
            createdAt: now,
          },
          { session },
        );
        await appendCommit(this.db, internal, "Restored project archive");
      }
      const kv = data.kv
        .filter((row) => row.expiresAt > now)
        .map((row) => ({
          ...restoreFields(row, cipherTenant, ["json"]),
          owner,
          _id: JSON.stringify([owner, row.namespace, row.key]),
        }));
      if (kv.length) await typed(this.db, "kv_entries").insertMany(kv, { session });
      const objects = data.objects.map((row) => ({
        ...restoreFields(row, cipherTenant, ["value"]),
        owner,
        _id: JSON.stringify([owner, row.namespace, row.id]),
      }));
      if (objects.length) await typed(this.db, "durable_objects").insertMany(objects, { session });
      return { projectId: target, name: projectName };
    });
  }
}
