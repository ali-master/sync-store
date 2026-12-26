import * as z from "zod";
import { operation } from "./operation";

export const capacity = {
  report: operation(
    "admin:read",
    "Review completed UTC hours of project traffic and quota pressure",
    z.strictObject({ hours: z.int().min(1).max(168), threshold: z.int().positive() }),
    { hours: 24, threshold: 10000 },
    async (ctx, { hours, threshold }) => {
      const end = new Date();
      end.setUTCMinutes(0, 0, 0);
      const start = new Date(+end - hours * 3600000);
      const items = await ctx.database.native
        .collection("operation_metrics")
        .aggregate(
          [
            {
              $match: {
                tenantId: ctx.tenant ?? "default",
                project: ctx.project,
                time: { $gte: start, $lt: end },
                apiKeyId: { $ne: "" },
              },
            },
            {
              $group: {
                _id: { $dateTrunc: { date: "$time", unit: "hour" } },
                requests: { $sum: "$httpRequests" },
                errors: { $sum: "$httpErrors" },
                rejected: { $sum: "$quotaRejections" },
              },
            },
            { $sort: { _id: 1 } },
            {
              $project: {
                _id: 0,
                hour: "$_id",
                requests: 1,
                errors: 1,
                rejected: 1,
                overThreshold: { $gte: ["$requests", threshold] },
              },
            },
          ],
          { maxTimeMS: 3000, allowDiskUse: false },
        )
        .toArray();
      return {
        start,
        end,
        threshold,
        peak: Math.max(0, ...items.map((i) => i.requests)),
        hoursAtCapacity: items.filter((i) => i.overThreshold).length,
        items,
      };
    },
  ),
};
