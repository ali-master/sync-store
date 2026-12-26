import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import type { Db } from "mongodb";
import { openValue, sealValue, tenantOfOwner, valueDigest } from "../../modules/db/value-cipher";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import type { Context } from "./operation";

export type Flag = { name: string; enabled: boolean; percent: number; users: string[] };
type Scope = { owner: string; namespace: string };
type Head = { branch: string; version: number };
type Repo = Scope & { _id: string; latest: number; heads: Head[] };
type Blob = Scope & { _id: string; json: string };
type Entry = { name: string; id: string };
type Delta = { name: string; before?: string; after?: string };
type Commit = Scope &
  Head & {
    parent: number | null;
    mergedFrom?: number;
    restoredFrom?: number;
    action: "baseline" | "commit" | "branch" | "merge" | "restore";
    actor: string | null;
    via: "api" | "admin" | "mcp" | "baseline";
    operator?: string;
    at: Date;
    message: string;
    tree: Entry[];
    changes: Delta[];
  };
type Edit = { branch: string; expectedVersion?: number; message: string } & (
  | {
      action: "commit";
      createOnly?: boolean;
      changes: Array<Flag | { name: string; remove: true }>;
    }
  | { action: "branch"; from: number }
  | { action: "restore"; from: number }
  | { action: "merge"; source: string; sourceVersion: number }
);
const fields = ["enabled", "percent", "users"] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const options = () => ({ session: mutationSession.getStore() });
const tree = (entries: Entry[]) => new Map(entries.map(({ name, id }) => [name, id]));
const pageSize = 10;

export async function ensureFlagIndexes(db: Db) {
  const versions = db.collection("flag_versions");
  await versions.createIndex({ owner: 1, namespace: 1, version: -1 }, { unique: true });
  await versions.createIndex({ owner: 1, namespace: 1, branch: 1, version: -1 });
  await versions.createIndex({ owner: 1, namespace: 1, "changes.name": 1, version: -1 });
}
export const liveFlags = (ctx: Context) =>
  ctx.database.native.collection<Scope & Flag & { _id: string }>("service_flags");
export const liveId = (ctx: Context, name: string) =>
  JSON.stringify([ctx.owner, ctx.namespace, name]);

function differences(left: Entry[], right: Entry[]): Delta[] {
  const a = tree(left),
    b = tree(right);
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort()
    .filter((name) => a.get(name) !== b.get(name))
    .map((name) => ({ name, before: a.get(name), after: b.get(name) }));
}

/** The only mutable pointers are branch heads and the indexed main projection. */
export class FlagVersions {
  constructor(private ctx: Context) {}
  private get scope() {
    return { owner: this.ctx.owner, namespace: this.ctx.namespace };
  }
  private get repos() {
    return this.ctx.database.native.collection<Repo>("flag_repositories");
  }
  private get commits() {
    return this.ctx.database.native.collection<Commit>("flag_versions");
  }
  private get blobs() {
    return this.ctx.database.native.collection<Blob>("flag_values");
  }
  private get tenant() {
    return tenantOfOwner(this.ctx.owner);
  }
  private get repoId() {
    return JSON.stringify([this.ctx.owner, this.ctx.namespace]);
  }

  private async put(values: Flag[]) {
    const blobs = values.map(({ name, enabled, percent, users }) => {
      const json = JSON.stringify({ name, enabled, percent, users });
      const _id = valueDigest(this.tenant, JSON.stringify([this.repoId, json]));
      return { ...this.scope, _id, json: sealValue(this.tenant, json) };
    });
    if (blobs.length)
      await this.blobs.bulkWrite(
        blobs.map((blob) => ({
          updateOne: {
            filter: { _id: blob._id },
            update: { $setOnInsert: blob },
            upsert: true,
          },
        })),
        options(),
      );
    return values.map(({ name }, i) => ({ name, id: blobs[i]._id }));
  }

  private async load(ids: (string | undefined)[]) {
    const keys = [...new Set(ids.filter((id): id is string => !!id))];
    const byId = new Map<string, Flag>();
    if (keys.length) {
      const cursor = this.blobs.find({ ...this.scope, _id: { $in: keys } }, options());
      for await (const row of cursor)
        byId.set(row._id, JSON.parse(openValue(this.tenant, row.json)));
      if (byId.size !== keys.length) throw new Error("Missing immutable flag value");
    }
    return byId;
  }

  /** Freeze existing installations exactly once, in the same transaction as the first edit. */
  private async repository(): Promise<Repo> {
    const _id = this.repoId;
    const repo = await this.repos.findOne({ _id }, options());
    if (repo) return repo;
    if (!mutationSession.getStore()) return inMutation(this.ctx.database, () => this.repository());
    const initial: Repo = {
      ...this.scope,
      _id,
      latest: 0,
      heads: [{ branch: "main", version: 0 }],
    };
    await this.repos.insertOne(initial, options());
    const entries: Entry[] = [];
    const cursor = liveFlags(this.ctx)
      .find(this.scope, { ...options(), projection: { _id: 0, owner: 0, namespace: 0 } })
      .sort({ name: 1 });
    let batch: Flag[] = [];
    for await (const flag of cursor) {
      batch.push(flag);
      if (batch.length === 32) {
        entries.push(...(await this.put(batch)));
        batch = [];
      }
    }
    entries.push(...(await this.put(batch)));
    await this.commits.insertOne(
      {
        ...this.scope,
        branch: "main",
        version: 0,
        action: "baseline",
        message: "Initial main state",
        at: new Date(),
        actor: null,
        via: "baseline",
        parent: null,
        tree: entries,
        changes: differences([], entries),
      },
      options(),
    );
    return initial;
  }

  private head(repo: Repo, branch: string) {
    const head = repo.heads.find((h) => h.branch === branch);
    if (!head) throw new NotFoundException("Unknown flag branch");
    return head.version;
  }

  private async get(version: number) {
    const row = await this.commits.findOne({ ...this.scope, version }, options());
    if (!row) throw new NotFoundException("Unknown flag version");
    return row;
  }

  async branches() {
    return (await this.repository()).heads;
  }
  async checkout(ref: string | number, offset: number) {
    const repo = await this.repository();
    const commit = await this.get(typeof ref === "string" ? this.head(repo, ref) : ref);
    const entries = commit.tree.slice(offset, offset + pageSize);
    const values = await this.load(entries.map((e) => e.id));
    return {
      version: commit.version,
      branch: commit.branch,
      total: commit.tree.length,
      next: offset + pageSize < commit.tree.length ? offset + pageSize : null,
      items: entries.map((e) => values.get(e.id)!),
    };
  }
  async preview(version: number, name: string) {
    await this.repository();
    const id = (await this.get(version)).tree.find((e) => e.name === name)?.id;
    return id ? (await this.load([id])).get(id) : undefined;
  }
  async history(filter: { branch?: string; name?: string; before?: number }) {
    await this.repository();
    const rows = await this.commits
      .find(
        {
          ...this.scope,
          ...(filter.branch ? { branch: filter.branch } : {}),
          ...(filter.name ? { "changes.name": filter.name } : {}),
          ...(filter.before !== undefined ? { version: { $lt: filter.before } } : {}),
        },
        { projection: { _id: 0, owner: 0, namespace: 0, tree: 0, changes: 0 } },
      )
      .sort({ version: -1 })
      .limit(51)
      .toArray();
    return { items: rows.slice(0, 50), before: rows.length > 50 ? rows[49].version : null };
  }

  /** Resolve field changes from immutable values, never from the current rollout. */
  private async details(changes: Delta[], offset: number) {
    const page = changes.slice(offset, offset + pageSize);
    const values = await this.load(page.flatMap((c) => [c.before, c.after]));
    return {
      total: changes.length,
      next: offset + pageSize < changes.length ? offset + pageSize : null,
      items: page.map((c) => {
        const before = c.before ? values.get(c.before) : undefined,
          after = c.after ? values.get(c.after) : undefined;
        return {
          name: c.name,
          action: !before ? "added" : !after ? "removed" : "modified",
          fields: fields
            .filter((k) => !same(before?.[k], after?.[k]))
            .map((field) => ({
              field,
              before: before?.[field] ?? null,
              after: after?.[field] ?? null,
            })),
        };
      }),
    };
  }
  async audit(version: number, offset: number, name?: string) {
    await this.repository();
    const {
      tree: _,
      changes,
      owner: _owner,
      namespace: _namespace,
      _id,
      ...metadata
    } = await this.get(version);
    return {
      ...metadata,
      ...(await this.details(name ? changes.filter((c) => c.name === name) : changes, offset)),
    };
  }
  async diff(from: number, to: number, offset: number) {
    await this.repository();
    const a = await this.get(from),
      b = await this.get(to);
    return { from, to, ...(await this.details(differences(a.tree, b.tree), offset)) };
  }

  /** Walk both parent chains newest first. Only the graph edges are read. */
  private async common(a: number, b: number) {
    const left = new Set([a]),
      right = new Set([b]);
    const cursor = this.commits
      .find(
        { ...this.scope, version: { $lte: Math.max(a, b) } },
        { ...options(), projection: { version: 1, parent: 1, mergedFrom: 1 }, maxTimeMS: 5000 },
      )
      .sort({ version: -1 });
    for await (const row of cursor) {
      if (left.has(row.version) && right.has(row.version)) return row.version;
      for (const path of [left, right])
        if (path.has(row.version)) {
          if (row.parent !== null) path.add(row.parent);
          if (row.mergedFrom !== undefined) path.add(row.mergedFrom);
        }
    }
    throw new ConflictException("No shared flag ancestor");
  }

  private async merge(target: Commit, source: Commit) {
    const base = await this.get(await this.common(target.version, source.version));
    const result = tree(target.tree),
      incoming = differences(base.tree, source.tree);
    const edits: Flag[] = [];
    const concurrent = incoming.filter(
      ({ name, before, after }) => result.get(name) !== before && result.get(name) !== after,
    );
    for (const { name, before, after } of incoming) {
      if (result.get(name) !== before) continue;
      if (after) result.set(name, after);
      else result.delete(name);
    }
    for (let i = 0; i < concurrent.length; i += 16) {
      const page = concurrent.slice(i, i + 16);
      const values = await this.load(page.flatMap((c) => [c.before, c.after, result.get(c.name)]));
      for (const delta of page) {
        const { name, before, after } = delta,
          ours = result.get(name);
        const a = ours ? values.get(ours) : undefined,
          b = after ? values.get(after) : undefined;
        const original = before ? values.get(before) : undefined;
        if (same(a, b) || same(b, original)) continue;
        if (same(a, original)) {
          if (after) result.set(name, after);
          else result.delete(name);
          continue;
        }
        if (!a || !b || !original) throw new ConflictException("Flag merge conflict on " + name);
        const merged = { ...a };
        for (const field of fields) {
          if (same(a[field], b[field]) || same(b[field], original[field])) continue;
          if (!same(a[field], original[field]))
            throw new ConflictException("Flag merge conflict on " + name + "." + field);
          Object.assign(merged, { [field]: b[field] });
        }
        edits.push(merged);
      }
      for (const entry of await this.put(edits)) result.set(entry.name, entry.id);
      edits.length = 0;
    }
    return result;
  }

  /** Compare and advance one head. MongoDB retries write conflicts against a fresh snapshot. */
  async edit(input: Edit) {
    return inMutation(this.ctx.database, async () => {
      const repo = await this.repository();
      const { branch, message, action } = input;
      if (action === "branch") {
        if (repo.heads.some((h) => h.branch === branch))
          throw new ConflictException("Branch already exists");
        if (repo.heads.length >= 128) throw new BadRequestException("Branch limit reached");
      }
      const parent = action === "branch" ? input.from : this.head(repo, branch);
      if (input.expectedVersion !== undefined && input.expectedVersion !== parent)
        throw new ConflictException("Flag branch moved. Checkout again before committing");
      const current = await this.get(parent);
      let result = tree(current.tree);
      if (action === "commit") {
        const names = input.changes.map((c) => c.name);
        if (new Set(names).size !== names.length)
          throw new BadRequestException("Duplicate flag in commit");
        if (input.createOnly && input.changes.some((c) => "remove" in c || result.has(c.name)))
          throw new ConflictException("Only new flags may be added in create-only mode");
        const values = await this.load(names.map((n) => result.get(n)));
        const writes: Flag[] = [];
        for (const change of input.changes) {
          const id = result.get(change.name);
          if ("remove" in change) result.delete(change.name);
          else if (!id || !same(values.get(id), change)) writes.push(change);
        }
        for (const entry of await this.put(writes)) result.set(entry.name, entry.id);
      }
      if (action === "restore") result = tree((await this.get(input.from)).tree);
      if (action === "merge") {
        if (input.source === branch) throw new BadRequestException("Choose two different branches");
        if (this.head(repo, input.source) !== input.sourceVersion)
          throw new ConflictException("Source branch moved");
        result = await this.merge(current, await this.get(input.sourceVersion));
      }
      const entries = [...result.keys()].sort().map((name) => ({ name, id: result.get(name)! }));
      const changes = differences(current.tree, entries);
      if (!changes.length && action !== "branch" && action !== "merge")
        return { branch, version: parent, changed: 0 };
      const version = repo.latest + 1;
      const commit: Commit = {
        ...this.scope,
        branch,
        version,
        message,
        action,
        actor: this.ctx.actor,
        via: this.ctx.via ?? "api",
        ...(this.ctx.operator ? { operator: this.ctx.operator } : {}),
        at: new Date(Math.max(Date.now(), +current.at + 1)),
        parent,
        tree: entries,
        changes,
        ...(action === "restore" ? { restoredFrom: input.from } : {}),
        ...(action === "merge" ? { mergedFrom: input.sourceVersion } : {}),
      };
      await this.commits.insertOne(commit, options());
      const heads = repo.heads.filter((h) => h.branch !== branch);
      heads.push({ branch, version });
      await this.repos.updateOne(
        { _id: repo._id },
        { $set: { heads, latest: version } },
        options(),
      );
      if (branch === "main") {
        for (let i = 0; i < changes.length; i += 32) {
          const batch = changes.slice(i, i + 32);
          const flags = await this.load(batch.map((c) => c.after));
          await liveFlags(this.ctx).bulkWrite(
            batch.map((c) => {
              const _id = liveId(this.ctx, c.name);
              return c.after
                ? {
                    replaceOne: {
                      filter: { _id },
                      replacement: { _id, ...this.scope, ...flags.get(c.after)! },
                      upsert: true,
                    },
                  }
                : { deleteOne: { filter: { _id } } };
            }),
            options(),
          );
        }
      }
      return { branch, version, changed: changes.length };
    });
  }
}
