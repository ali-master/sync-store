import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { sealValue, openValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { encodeStorageJson } from "../server-storage/json";

type Tree = Record<string, unknown>;
type Head = { _id: string; tip: string; base: string };
type Commit = {
  _id: string;
  owner: string;
  actor: string;
  message: string;
  parent: string;
  json: string;
};
const heads = (ctx: Context) => ctx.database.native.collection<Head>("project_refs");
const commits = (ctx: Context) => ctx.database.native.collection<Commit>("project_commits");
const ref = (ctx: Context, branch: string) => JSON.stringify([ctx.owner, branch]);
const actor = (ctx: Context) => ctx.operator ?? ctx.actor;
async function head(ctx: Context, branch: string) {
  const _id = ref(ctx, branch);
  const row = await heads(ctx).findOne({ _id }, { session: mutationSession.getStore() });
  if (row) return row;
  if (branch !== "main") throw new NotFoundException();
  return { _id, tip: "root", base: "root" };
}
async function tree(ctx: Context, id: string): Promise<Tree> {
  if (id === "root") return {};
  const row = await commits(ctx).findOne(
    { _id: id, owner: ctx.owner },
    { session: mutationSession.getStore() },
  );
  if (!row) throw new NotFoundException();
  return JSON.parse(openValue(tenantOfOwner(ctx.owner), row.json));
}
function changes(a: Tree, b: Tree) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]),
  );
}
async function save(ctx: Context, h: Head, values: Tree, message: string) {
  const session = mutationSession.getStore();
  const text = encodeStorageJson(values, "KV value");
  if (Buffer.byteLength(text) > 131072) throw new BadRequestException("Snapshot too large");
  const tip = randomUUID();
  await commits(ctx).insertOne(
    {
      _id: tip,
      owner: ctx.owner,
      actor: actor(ctx),
      message,
      parent: h.tip,
      json: sealValue(tenantOfOwner(ctx.owner), text),
    },
    { session },
  );
  await heads(ctx).updateOne(
    { _id: h._id },
    { $set: { tip, base: h.base } },
    { upsert: true, session },
  );
  return { tip };
}
const branch = identifier.refine((n) => n !== "main");
const snapshot = z.record(z.string().regex(/^[a-z-]+\/[a-zA-Z0-9._-]{1,120}$/), z.json());
const pr = z.strictObject({ branch, source: identifier, target: identifier });
const sample = { branch: "release", source: "root", target: "root" };
async function preview(ctx: Context, v: z.infer<typeof pr>) {
  const h = await head(ctx, v.branch),
    main = await head(ctx, "main");
  if (h.tip !== v.source || main.tip !== v.target || h.tip === h.base)
    throw new ConflictException("Refresh both heads");
  const base = await tree(ctx, h.base),
    source = await tree(ctx, h.tip),
    target = await tree(ctx, main.tip);
  const delta = changes(base, source),
    other = new Set(changes(base, target)),
    different = new Set(changes(source, target));
  const conflicts = delta.filter((k) => other.has(k) && different.has(k));
  return { delta, conflicts, source, target, main, h };
}
const replay = z.strictObject({ branch, expected: identifier, revision: z.uuid() });
const replaySample = {
  branch: "release",
  expected: "root",
  revision: "00000000-0000-4000-8000-000000000000",
};
async function applyRevision(ctx: Context, v: z.infer<typeof replay>, reverse: boolean) {
  return inMutation(ctx.database, async () => {
    const h = await head(ctx, v.branch);
    if (v.expected !== h.tip) throw new ConflictException("Branch advanced");
    const session = mutationSession.getStore();
    const entry = await commits(ctx).findOne(
      { _id: v.revision, owner: ctx.owner },
      { session, projection: { parent: 1 } },
    );
    if (!entry) throw new NotFoundException();
    const original = await tree(ctx, entry.parent),
      updated = await tree(ctx, v.revision),
      target = await tree(ctx, h.tip);
    const left = reverse ? updated : original,
      right = reverse ? original : updated;
    const delta = changes(left, right),
      changed = new Set(changes(left, target)),
      different = new Set(changes(right, target));
    const conflicts = delta.filter((path) => changed.has(path) && different.has(path));
    if (conflicts.length) throw new ConflictException({ conflicts });
    for (const path of delta) {
      if (Object.hasOwn(right, path)) target[path] = right[path];
      else delete target[path];
    }
    return save(ctx, h, target, (reverse ? "Revert " : "Cherry-pick ") + v.revision);
  });
}
type Review = z.infer<typeof pr> & {
  _id: string;
  owner: string;
  author: string;
  at: Date;
  merged?: string;
  reviewer?: string;
};
const reviews = (ctx: Context) => ctx.database.native.collection<Review>("project_reviews");
const reviewId = (ctx: Context, v: z.infer<typeof pr>) =>
  JSON.stringify([ctx.owner, v.branch, v.source, v.target]);
export const version_control = {
  propose: operation(
    "admin:write",
    "Open an immutable pull request for two exact revisions",
    pr,
    sample,
    async (ctx, v) => {
      const { delta, conflicts } = await preview(ctx, v);
      if (!delta.length) throw new ConflictException("No changes");
      const _id = reviewId(ctx, v);
      await reviews(ctx).updateOne(
        { _id },
        { $setOnInsert: { ...v, owner: ctx.owner, author: actor(ctx), at: new Date() } },
        { upsert: true },
      );
      return { changes: delta.length, conflicts };
    },
  ),
  proposals: operation(
    "admin:read",
    "Review recent pull requests and their merge decisions",
    z.strictObject({}),
    {},
    async (ctx) =>
      reviews(ctx)
        .find({ owner: ctx.owner }, { projection: { _id: 0, owner: 0 } })
        .sort({ at: -1 })
        .limit(50)
        .toArray(),
  ),
  history: operation(
    "admin:read",
    "Walk a branch from its head or a specific commit",
    z.strictObject({ branch: identifier, before: z.uuid().optional() }),
    { branch: "main" },
    async (ctx, v) => {
      let id = v.before ?? (await head(ctx, v.branch)).tip;
      const items: { revision: string; message: string; actor: string; parent: string }[] = [];
      while (id !== "root" && items.length < 20) {
        const row = await commits(ctx).findOne(
          { _id: id, owner: ctx.owner },
          { projection: { message: 1, actor: 1, parent: 1 } },
        );
        if (!row) throw new NotFoundException();
        items.push({ revision: id, message: row.message, actor: row.actor, parent: row.parent });
        id = row.parent;
      }
      return { items, next: id === "root" ? null : id };
    },
  ),
  snapshot: operation(
    "admin:read",
    "Read an immutable revision without moving a branch",
    z.strictObject({ revision: z.uuid() }),
    { revision: replaySample.revision },
    async (ctx, v) => ({ resources: await tree(ctx, v.revision) }),
  ),
  "cherry-pick": operation(
    "admin:write",
    "Apply the delta of one revision on a working branch",
    replay,
    replaySample,
    async (ctx, v) => applyRevision(ctx, v, false),
  ),
  revert: operation(
    "admin:write",
    "Commit the inverse change on a working branch",
    replay,
    replaySample,
    async (ctx, v) => applyRevision(ctx, v, true),
  ),

  checkout: operation(
    "admin:read",
    "Inspect branch resources",
    z.strictObject({ branch: identifier }),
    { branch: "main" },
    async (ctx, v) => {
      const h = await head(ctx, v.branch);
      return { tip: h.tip, resources: await tree(ctx, h.tip) };
    },
  ),
  branch: operation(
    "admin:write",
    "Fork the current protected main revision",
    z.strictObject({ branch }),
    { branch: "release" },
    async (ctx, v) => {
      const { tip } = await head(ctx, "main");
      try {
        await heads(ctx).insertOne({ _id: ref(ctx, v.branch), tip, base: tip });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) throw new ConflictException();
        throw e;
      }
      return { tip };
    },
  ),
  commit: operation(
    "admin:write",
    "Commit a complete resource snapshot",
    z.strictObject({
      branch,
      expected: identifier,
      message: z.string().min(1).max(256),
      resources: snapshot,
    }),
    {
      branch: "release",
      expected: "root",
      message: "Update theme",
      resources: { "kv/theme": "dark" },
    },
    async (ctx, v) =>
      inMutation(ctx.database, async () => {
        const h = await head(ctx, v.branch);
        if (v.expected !== h.tip) throw new ConflictException();
        return save(ctx, h, v.resources, v.message);
      }),
  ),
  diff: operation(
    "admin:read",
    "Review a proposed merge and conflicting paths",
    pr,
    sample,
    async (ctx, v) => {
      const { delta, conflicts, source, target } = await preview(ctx, v);
      return delta.map((path) => ({
        path,
        before: target[path],
        after: source[path],
        conflict: conflicts.includes(path),
      }));
    },
  ),
  merge: operation(
    "admin:write",
    "Approve and merge exact heads into protected main",
    pr,
    sample,
    async (ctx, v) =>
      inMutation(ctx.database, async () => {
        const { delta, conflicts, source, target, main, h } = await preview(ctx, v);
        if (conflicts.length) throw new ConflictException({ conflicts });
        const session = mutationSession.getStore();
        const author = await commits(ctx).findOne({ _id: v.source, owner: ctx.owner }, { session });
        if (!author || author.actor === actor(ctx))
          throw new ForbiddenException("Independent reviewer required");
        for (const k of delta) {
          if (Object.hasOwn(source, k)) target[k] = source[k];
          else delete target[k];
        }
        const review = await reviews(ctx).findOne({ _id: reviewId(ctx, v) }, { session });
        if (review?.author === actor(ctx))
          throw new ForbiddenException("Independent reviewer required");
        const result = await save(ctx, main, target, "Merge " + v.source);
        if (review)
          await reviews(ctx).updateOne(
            { _id: review._id },
            { $set: { merged: result.tip, reviewer: actor(ctx) } },
            { session },
          );
        await heads(ctx).updateOne(
          { _id: h._id },
          { $set: { base: result.tip, tip: result.tip } },
          { session },
        );
        return result;
      }),
  ),
};
