import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";

const step = z.strictObject({
  name: identifier,
  approval: z.boolean(),
  attempts: z.int().min(1).max(10),
});
const start = z.strictObject({
  id: identifier,
  release: identifier,
  steps: z.array(step).min(1).max(64),
});
type Run = z.infer<typeof start> & {
  _id: string;
  actor: string;
  version: number;
  index: number;
  attempt: number;
  state: "running" | "waiting" | "failed" | "completed";
  available: Date;
  claim?: { worker: string; until: Date };
};
const runs = (ctx: Context) => ctx.database.native.collection<Run>("workflow_runs");
const key = (ctx: Context, id: string) => JSON.stringify([ctx.owner, ctx.namespace, id]);
const read = async (ctx: Context, id: string) => {
  const row = await runs(ctx).findOne({ _id: key(ctx, id) });
  if (!row) throw new NotFoundException();
  return row;
};
const sample = {
  id: "release-1",
  release: "v1",
  steps: [
    { name: "build", attempts: 3, approval: false },
    { name: "deploy", attempts: 1, approval: true },
  ],
};
export const workflows = {
  inspect: operation(
    "admin:read",
    "Inspect the durable cursor and retry deadline",
    z.strictObject({ id: identifier }),
    { id: sample.id },
    async (ctx, v) => read(ctx, v.id),
  ),
  start: operation(
    "admin:write",
    "Launch an immutable sequence of work and review steps",
    start,
    sample,
    async (ctx, v) => {
      const row: Run = {
        _id: key(ctx, v.id),
        ...v,
        actor: ctx.operator ?? ctx.actor,
        version: 1,
        index: 0,
        attempt: 0,
        available: new Date(),
        state: v.steps[0].approval ? "waiting" : "running",
      };
      try {
        await runs(ctx).insertOne(row);
      } catch (e) {
        if ((e as { code?: number }).code === 11000) throw new ConflictException();
        throw e;
      }
      return row;
    },
  ),
  claim: operation(
    "admin:write",
    "Reserve one due step for a worker",
    z.strictObject({
      id: identifier,
      version: z.int().positive(),
      worker: identifier,
      seconds: z.int().min(1).max(900),
    }),
    { id: sample.id, version: 1, worker: "worker-1", seconds: 30 },
    async (ctx, v) => {
      const run = await runs(ctx).findOneAndUpdate(
        {
          _id: key(ctx, v.id),
          version: v.version,
          state: "running",
          $expr: {
            $and: [
              { $lte: ["$available", "$$NOW"] },
              { $lte: [{ $ifNull: ["$claim.until", new Date(0)] }, "$$NOW"] },
            ],
          },
        },
        [
          {
            $set: {
              version: { $add: ["$version", 1] },
              claim: { worker: v.worker, until: { $add: ["$$NOW", v.seconds * 1000] } },
            },
          },
        ],
        { returnDocument: "after" },
      );
      if (!run) throw new ConflictException("Step unavailable");
      return run;
    },
  ),
  advance: operation(
    "admin:write",
    "Report a result or review a waiting step",
    z.strictObject({
      id: identifier,
      version: z.int().positive(),
      worker: identifier.optional(),
      result: z.enum(["success", "error", "approve", "reject"]),
    }),
    { id: sample.id, version: 1, result: "success" },
    async (ctx, v) => {
      const run = await read(ctx, v.id);
      const current = run.steps[run.index];
      if (
        run.version !== v.version ||
        v.worker !== run.claim?.worker ||
        (run.claim && run.claim.until <= new Date()) ||
        !current ||
        run.state === "failed" ||
        run.available > new Date() ||
        current.approval !== ["approve", "reject"].includes(v.result)
      )
        throw new ConflictException();
      if (current.approval && (ctx.via === "mcp" || (ctx.operator ?? ctx.actor) === run.actor))
        throw new ForbiddenException("Another administrator must review");
      if (v.result === "error" || v.result === "reject") {
        run.attempt++;
        if (current.approval || run.attempt >= current.attempts) run.state = "failed";
        else run.available = new Date(Date.now() + 1000 * 2 ** run.attempt);
      } else {
        run.index++;
        run.attempt = 0;
        run.state =
          run.index === run.steps.length
            ? "completed"
            : run.steps[run.index].approval
              ? "waiting"
              : "running";
      }
      delete run.claim;
      run.version++;
      if (!(await runs(ctx).replaceOne({ _id: run._id, version: v.version }, run)).matchedCount)
        throw new ConflictException();
      return run;
    },
  ),
};
