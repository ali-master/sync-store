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
export const version_control = {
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
        const result = await save(ctx, main, target, "Merge " + v.source);
        await heads(ctx).updateOne(
          { _id: h._id },
          { $set: { base: result.tip, tip: result.tip } },
          { session },
        );
        return result;
      }),
  ),
};
