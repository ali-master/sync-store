import { createHash } from "node:crypto";
import * as z from "zod";
import { branchName } from "../sync-storage/services/access-policy";
import { FlagVersions, liveFlags, liveId, type Flag } from "./flag-versions";
import { identifier, key, operation, type Context } from "./operation";

const settings = z.strictObject({
  name: identifier,
  enabled: z.boolean(),
  percent: z.number().int().min(0).max(100),
  users: z.array(key).max(500).default([]),
});
const evaluation = z.strictObject({ name: identifier, user: key.optional() });
const branch = z
  .string()
  .max(80)
  .refine((v) => {
    try {
      branchName(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid branch");
const version = z.number().int().nonnegative();
const message = z.string().trim().min(1).max(256);
const target = { branch, expectedVersion: version, message };
const offset = version.default(0);
const sample = { name: "new-search", enabled: true, percent: 10, users: [] };
const initial = { branch: "main", expectedVersion: 0 };
const ref = z.union([branch, version]);

function evaluate(ctx: Context, i: z.infer<typeof evaluation>, flag?: Flag | null) {
  const user = ctx.subject ?? i.user ?? ctx.actor;
  const bucket =
    createHash("sha256")
      .update(JSON.stringify([liveId(ctx, i.name), user]))
      .digest()
      .readUInt32BE() /
    2 ** 32;
  return { enabled: !!flag?.enabled && (flag.users.includes(user) || bucket < flag.percent / 100) };
}

// Full targeting rules contain user IDs. Only the live evaluation is delegated to browsers.
function inspect<T extends z.ZodObject>(
  description: string,
  schema: T,
  sample: z.input<T>,
  run: (ctx: Context, i: z.output<T>) => Promise<unknown>,
) {
  return { ...operation("flags:write", description, schema, sample, run), read: true };
}
export const flags = {
  evaluate: operation(
    "flags:read",
    "Evaluate the published main branch for the authenticated subject.",
    evaluation,
    { name: sample.name },
    async (ctx, i) => evaluate(ctx, i, await liveFlags(ctx).findOne({ _id: liveId(ctx, i.name) })),
  ),
  list: operation(
    "flags:write",
    "Inspect up to 100 published configurations.",
    z.strictObject({}),
    {},
    async (ctx) =>
      liveFlags(ctx)
        .find(
          { owner: ctx.owner, namespace: ctx.namespace },
          { projection: { owner: 0, _id: 0, namespace: 0 } },
        )
        .limit(100)
        .toArray(),
  ),
  save: operation(
    "flags:write",
    "Commit one flag directly to main.",
    settings,
    sample,
    async (ctx, i) => ({
      saved: true,
      ...(await new FlagVersions(ctx).edit({
        branch: "main",
        action: "commit",
        message: "Save " + i.name,
        changes: [i],
      })),
    }),
  ),
  remove: operation(
    "flags:write",
    "Commit a deletion to main. Historical versions are preserved.",
    z.strictObject({ name: identifier }),
    { name: sample.name },
    async (ctx, i) => {
      const result = await new FlagVersions(ctx).edit({
        branch: "main",
        action: "commit",
        message: "Remove " + i.name,
        changes: [{ name: i.name, remove: true }],
      });
      return { ...result, removed: result.changed > 0 };
    },
  ),
  branches: inspect(
    "List branch heads and immutable version numbers.",
    z.strictObject({}),
    {},
    (ctx) => new FlagVersions(ctx).branches(),
  ),
  checkout: inspect(
    "Read a branch name or immutable version number. Page by offset using the returned version.",
    z.strictObject({ ref, offset }),
    { ref: "main", offset: 0 },
    (ctx, i) => new FlagVersions(ctx).checkout(i.ref, i.offset),
  ),
  preview: inspect(
    "Evaluate a flag at an immutable version without publishing it.",
    evaluation.extend({ version }),
    { version: 0, name: sample.name, user: "user-42" },
    async (ctx, i) => evaluate(ctx, i, await new FlagVersions(ctx).preview(i.version, i.name)),
  ),
  branch: operation(
    "flags:write",
    "Fork a new branch at a specific version.",
    z.strictObject({ branch, from: version, message }),
    { branch: "staging", from: 0, message: "Start staging" },
    (ctx, i) => new FlagVersions(ctx).edit({ ...i, action: "branch" }),
  ),
  commit: operation(
    "flags:write",
    "Commit up to 32 replacements or deletions atomically at the expected head.",
    z.strictObject({
      ...target,
      createOnly: z.boolean().optional(),
      changes: z
        .array(z.union([settings, z.strictObject({ name: identifier, remove: z.literal(true) })]))
        .min(1)
        .max(32),
    }),
    { ...initial, message: "Roll out new search", changes: [sample] },
    (ctx, i) => new FlagVersions(ctx).edit({ ...i, action: "commit" }),
  ),
  history: inspect(
    "List commits newest first. Filter by branch or flag name and page with before.",
    z.strictObject({
      branch: branch.optional(),
      name: identifier.optional(),
      before: version.optional(),
    }),
    {},
    (ctx, i) => new FlagVersions(ctx).history(i),
  ),
  audit: inspect(
    "Read the actor, parents and before/after fields of one commit.",
    z.strictObject({ version, offset, name: identifier.optional() }),
    { version: 0, offset: 0 },
    (ctx, i) => new FlagVersions(ctx).audit(i.version, i.offset, i.name),
  ),
  diff: inspect(
    "Compare targeting rules between two immutable versions.",
    z.strictObject({ from: version, to: version, offset }),
    { from: 0, to: 1, offset: 0 },
    (ctx, i) => new FlagVersions(ctx).diff(i.from, i.to, i.offset),
  ),
  merge: operation(
    "flags:write",
    "Merge a reviewed source version into a target branch. Conflicting fields reject the entire merge.",
    z.strictObject({ ...target, source: branch, sourceVersion: version }),
    { ...initial, source: "staging", sourceVersion: 1, message: "Publish staging" },
    (ctx, i) => new FlagVersions(ctx).edit({ ...i, action: "merge" }),
  ),
  restore: operation(
    "flags:write",
    "Restore a snapshot by appending a commit. Never rewrites history.",
    z.strictObject({ ...target, from: version }),
    { ...initial, from: 0, message: "Restore known configuration" },
    (ctx, i) => new FlagVersions(ctx).edit({ ...i, action: "restore" }),
  ),
};
