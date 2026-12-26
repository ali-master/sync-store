import { createHash } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
const setup = z.strictObject({
  name: identifier,
  variants: z.array(identifier).min(2).max(8),
  segment: identifier,
  rollout: z.int().min(1).max(100),
  minSamples: z.int().min(10).max(1000000),
  maxFailureRate: z.number().min(0).max(1),
});
type Run = z.infer<typeof setup> & {
  _id: string;
  active: boolean;
  stopReason?: "safety" | "manual";
  metrics: { exposed: number; converted: number; failed: number }[];
};
type RecordRow = { _id: string; index: number; result?: string };
const runs = (ctx: Context) => ctx.database.native.collection<Run>("experiments");
const rows = (ctx: Context) => ctx.database.native.collection<RecordRow>("experiment_assignments");
const key = (ctx: Context, name: string) => JSON.stringify([ctx.owner, ctx.namespace, name]);
const input = z.strictObject({ name: identifier, subject: identifier, segment: identifier });
const sample = { name: "checkout", subject: "user1", segment: "beta" };
const lookup = async (ctx: Context, name: string) => {
  const row = await runs(ctx).findOne(
    { _id: key(ctx, name) },
    { session: mutationSession.getStore() },
  );
  if (!row) throw new NotFoundException();
  return row;
};
const assignment = (run: Run, subject: string) =>
  createHash("sha256")
    .update(JSON.stringify([run._id, subject]))
    .digest();
// Two-sided, fixed-horizon proportion test at family-wise alpha 0.05 (Bonferroni).
export function comparison(metrics: Run["metrics"], index: number, minSamples: number) {
  const base = metrics[0],
    arm = metrics[index];
  if (
    !index ||
    [base, arm].some(
      (m) => m.exposed < minSamples || m.converted < 10 || m.exposed - m.converted < 10,
    )
  )
    return null;
  const pooled = (base.converted + arm.converted) / (base.exposed + arm.exposed);
  const difference = arm.converted / arm.exposed - base.converted / base.exposed;
  const zScore =
    difference / Math.sqrt(pooled * (1 - pooled) * (1 / base.exposed + 1 / arm.exposed));
  const critical = [1.959964, 2.241403, 2.39398, 2.497706, 2.57583, 2.638258, 2.69011][
    metrics.length - 2
  ];
  return { difference, zScore, significant: Math.abs(zScore) > critical };
}
export const experiments = {
  launch: operation(
    "admin:write",
    "Start a segmented canary with a failure guardrail",
    setup,
    {
      name: "checkout",
      variants: ["control", "blue"],
      segment: "beta",
      rollout: 10,
      minSamples: 100,
      maxFailureRate: 0.05,
    },
    async (ctx, v) => {
      if (new Set(v.variants).size !== v.variants.length)
        throw new BadRequestException("Duplicate variant");
      try {
        await runs(ctx).insertOne({
          ...v,
          _id: key(ctx, v.name),
          active: true,
          metrics: v.variants.map(() => ({ exposed: 0, converted: 0, failed: 0 })),
        });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) throw new ConflictException();
        throw e;
      }
      return { active: true };
    },
  ),
  assign: operation(
    "experiments:write",
    "Allocate once per authenticated application subject",
    input,
    sample,
    async (ctx, v) =>
      inMutation(ctx.database, async () => {
        const run = await lookup(ctx, v.name);
        const hash = assignment(run, v.subject);
        if (!run.active || run.segment !== v.segment || hash.readUInt32BE(0) % 100 >= run.rollout)
          return { variant: run.variants[0], enrolled: false };
        const session = mutationSession.getStore(),
          index = hash.readUInt32BE(4) % run.variants.length;
        const _id = hash.toString("hex");
        const saved = await rows(ctx).updateOne(
          { _id },
          { $setOnInsert: { index } },
          { session, upsert: true },
        );
        if (saved.upsertedCount)
          await runs(ctx).updateOne(
            { _id: run._id },
            { $inc: { ["metrics." + index + ".exposed"]: 1 } },
            { session },
          );
        return { variant: run.variants[index], enrolled: true };
      }),
  ),
  record: operation(
    "experiments:write",
    "Record one terminal outcome and check automatic rollback",
    input.extend({ outcome: z.enum(["converted", "failed", "neutral"]) }),
    { ...sample, outcome: "converted" },
    async (ctx, v) =>
      inMutation(ctx.database, async () => {
        const session = mutationSession.getStore(),
          run = await lookup(ctx, v.name);
        if (!run.active || run.segment !== v.segment) throw new ConflictException();
        const _id = assignment(run, v.subject).toString("hex");
        const row = await rows(ctx).findOneAndUpdate(
          { _id, result: { $exists: false } },
          { $set: { result: v.outcome } },
          { session },
        );
        if (!row) throw new ConflictException("Missing or settled assignment");
        const metric = run.metrics[row.index];
        if (v.outcome !== "neutral") metric[v.outcome]++;
        if (
          row.index > 0 &&
          metric.exposed >= run.minSamples &&
          metric.failed / metric.exposed > run.maxFailureRate
        ) {
          run.active = false;
          run.stopReason = "safety";
        }
        await runs(ctx).updateOne(
          { _id: run._id },
          {
            $set: {
              metrics: run.metrics,
              active: run.active,
              ...(!run.active ? { stopReason: run.stopReason } : {}),
            },
          },
          { session },
        );
        return { active: run.active };
      }),
  ),
  report: operation(
    "admin:read",
    "Review exposures, conversion rates and failures",
    z.strictObject({ name: identifier }),
    { name: sample.name },
    async (ctx, v) => {
      const run = await lookup(ctx, v.name);
      return {
        active: run.active,
        stopReason: run.stopReason ?? null,
        items: run.metrics.map((m, i) => ({
          ...m,
          variant: run.variants[i],
          comparison:
            run.stopReason === "manual" ? comparison(run.metrics, i, run.minSamples) : null,
          conversion: m.exposed ? m.converted / m.exposed : null,
        })),
      };
    },
  ),
  stop: operation(
    "admin:write",
    "Send all future assignments to control",
    z.strictObject({ name: identifier }),
    { name: sample.name },
    async (ctx, v) => {
      if (
        !(
          await runs(ctx).updateOne(
            { _id: key(ctx, v.name), active: true },
            { $set: { active: false, stopReason: "manual" } },
          )
        ).matchedCount &&
        !(await runs(ctx).findOne({ _id: key(ctx, v.name) }, { projection: { _id: 1 } }))
      )
        throw new NotFoundException();
      return { active: false };
    },
  ),
};
