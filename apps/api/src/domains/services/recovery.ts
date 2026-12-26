import { ForbiddenException } from "@nestjs/common";
import * as z from "zod";
import { type Context, operation } from "./operation";
function scope(ctx: Context) {
  if (ctx.project !== "default")
    throw new ForbiddenException("Tenant-wide recovery access required");
  return { tenant: ctx.tenant, actor: ctx.actor };
}
export const recovery = {
  preview: operation(
    "admin:write",
    "Stage a historical snapshot of the project named by namespace at the start of a UTC second.",
    z.strictObject({ at: z.iso.datetime() }),
    { at: "2026-01-01T00:00:00Z" },
    async (ctx, i) => ctx.backups.historical(scope(ctx), ctx.namespace, new Date(i.at)),
  ),
  inspect: operation(
    "admin:read",
    "Inspect a staged backup before restoring.",
    z.strictObject({
      id: z.uuid(),
      kind: z.enum(["sync", "branches", "kv", "objects"]),
      offset: z.number().int().nonnegative(),
    }),
    { id: "00000000-0000-4000-8000-000000000000", kind: "sync", offset: 0 },
    async (ctx, i) => ctx.backups.inspect(scope(ctx), i.id, i.kind, i.offset),
  ),
  restore: operation(
    "admin:write",
    "Restore this administrator’s preview into a new isolated project.",
    z.strictObject({ id: z.uuid(), name: z.string().min(1).max(80) }),
    { id: "00000000-0000-4000-8000-000000000000", name: "Recovered project" },
    async (ctx, i) => ctx.backups.restore(scope(ctx), i.id, i.name),
  ),
};
