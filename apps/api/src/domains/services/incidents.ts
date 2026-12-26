import { ConflictException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
const stage = z.enum(["investigating", "mitigating", "maintenance", "resolved"]);
type Entry = {
  owner: string;
  id: string;
  stage: z.infer<typeof stage>;
  actor: string;
  note: string;
  at: Date;
  version: number;
};
const rows = (ctx: Context) => ctx.database.native.collection<Entry>("service_incidents");
export const incidents = {
  status: operation(
    "admin:read",
    "Publish only the latest stage and timestamp for selected incidents",
    z.strictObject({ ids: z.array(identifier).min(1).max(20) }),
    { ids: ["api"] },
    async (ctx, v) => {
      return rows(ctx)
        .aggregate(
          [
            { $match: { owner: ctx.owner, id: { $in: v.ids } } },
            { $sort: { id: 1, version: -1 } },
            { $group: { _id: "$id", stage: { $first: "$stage" }, at: { $first: "$at" } } },
            { $project: { _id: 0, id: "$_id", stage: 1, at: 1 } },
            { $sort: { id: 1 } },
          ],
          { maxTimeMS: 1000 },
        )
        .toArray();
    },
  ),
  budget: operation(
    "admin:read",
    "Compute availability and error budget burn from completed HTTP traffic",
    z.strictObject({ hours: z.int().min(1).max(720), target: z.number().min(90).max(99.999) }),
    { hours: 24, target: 99.9 },
    async (ctx, v) => {
      const [row] = await ctx.database.native
        .collection("operation_metrics")
        .aggregate(
          [
            {
              $match: {
                tenantId: ctx.tenant ?? "default",
                project: ctx.project,
                time: { $gte: new Date(Date.now() - v.hours * 3600000) },
              },
            },
            {
              $group: {
                _id: null,
                total: { $sum: "$httpRequests" },
                failed: { $sum: "$httpErrors" },
              },
            },
          ],
          { maxTimeMS: 3000 },
        )
        .toArray();
      const total = row?.total ?? 0,
        failed = row?.failed ?? 0,
        allowed = (total * (100 - v.target)) / 100;
      return {
        total,
        failed,
        availability: total ? 100 * (1 - failed / total) : null,
        burn: allowed ? failed / allowed : null,
        remaining: allowed - failed,
      };
    },
  ),
  timeline: operation(
    "admin:read",
    "Recent updates and root cause notes",
    z.strictObject({ id: identifier }),
    { id: "api" },
    async (ctx, v) =>
      rows(ctx)
        .find({ owner: ctx.owner, id: v.id }, { projection: { _id: 0, owner: 0 } })
        .sort({ version: -1 })
        .limit(100)
        .toArray(),
  ),
  update: operation(
    "admin:write",
    "Append an incident update or maintenance notice",
    z.strictObject({
      id: identifier,
      version: z.int().nonnegative(),
      stage,
      note: z.string().min(1).max(2048),
    }),
    { id: "api", version: 0, stage: "investigating", note: "Investigating slow requests" },
    async (ctx, v) => {
      const previous = await rows(ctx).findOne(
        { owner: ctx.owner, id: v.id },
        { sort: { version: -1 } },
      );
      if ((previous?.version ?? 0) !== v.version || previous?.stage === "resolved")
        throw new ConflictException();
      const version = v.version + 1;
      try {
        await rows(ctx).insertOne({
          ...v,
          owner: ctx.owner,
          actor: ctx.operator ?? ctx.actor,
          at: new Date(),
          version,
        });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) throw new ConflictException();
        throw e;
      }
      return { version };
    },
  ),
};
