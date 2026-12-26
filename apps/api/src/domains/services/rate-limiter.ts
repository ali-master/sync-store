import { metrics } from "../metrics/metrics.service";
import { HttpException, Injectable } from "@nestjs/common";
import { MemoryStorageAdapter } from "@usex/nest-shield/storage";
import { RateLimitService } from "@usex/nest-shield/services";
import { createHash } from "node:crypto";
import * as z from "zod";
import { Database, InjectDatabase } from "../../modules/db";
import { operation, key } from "./operation";

const dimension = z.enum(["project", "user", "ip", "key", "namespace", "tool"]);
const rule = z.strictObject({
  dimension,
  limit: z.number().int().min(1).max(1000000),
  seconds: z.number().int().min(1).max(3600),
});
type Rule = z.infer<typeof rule>;
function rules(db: Database) {
  return db.native.collection<Rule & { _id: string; owner: string }>("service_limits");
}
async function consume(db: Database, owner: string, policy: Rule, subject: string) {
  const width = policy.seconds * 1000;
  const reset = (Math.floor(Date.now() / width) + 1) * width;
  const id = createHash("sha256")
    .update(JSON.stringify([owner, policy.dimension, subject, width, reset]))
    .digest("hex");
  const counter = await db.native
    .collection<{ _id: string; count: number; expiresAt: Date }>("limit_counts")
    .findOneAndUpdate(
      { _id: id },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(reset) } },
      { upsert: true, returnDocument: "after" },
    );
  const remaining = policy.limit - counter!.count;
  return { allowed: remaining >= 0, remaining: Math.max(0, remaining), reset };
}
@Injectable()
export class ProjectLimits {
  private cache = new Map<string, { expires: number; rules: Rule[] }>();
  // Only the services entry point is compatible with Nest 12. MongoDB enforces shared limits.
  private shield = new RateLimitService(
    { storage: { type: "memory" } },
    new MemoryStorageAdapter({ checkperiod: 0 }),
    {
      increment(name) {
        metrics.shieldChecks.inc({ result: name });
      },
      decrement() {},
      gauge() {},
      histogram() {},
      summary() {},
    },
  );
  constructor(@InjectDatabase() private db: Database) {}
  async check(owner: string, subjects: Partial<Record<Rule["dimension"], string>>) {
    let entry = this.cache.get(owner);
    if (!entry || entry.expires <= Date.now()) {
      entry = {
        expires: Date.now() + 1000,
        rules: await rules(this.db).find({ owner }).limit(6).toArray(),
      };
      if (this.cache.size >= 2048) this.cache.clear();
      this.cache.set(owner, entry);
    }
    for (const policy of entry.rules) {
      const subject = subjects[policy.dimension];
      if (!subject) continue;
      if (policy.dimension === "ip") {
        try {
          await this.shield.consume(
            {
              request: {},
              response: {},
              handler: null,
              class: null,
              ip: subject,
              userAgent: "",
              path: owner,
              method: "ALL",
              headers: {},
              timestamp: Date.now(),
            },
            {
              enabled: true,
              points: policy.limit,
              duration: policy.seconds,
              keyGenerator: () =>
                JSON.stringify([owner, subject, Math.floor(Date.now() / (policy.seconds * 1000))]),
            },
          );
        } catch {
          throw new HttpException("IP rate limit exceeded", 429);
        }
      }
      if (!(await consume(this.db, owner, policy, subject)).allowed)
        throw new HttpException("Rate limit exceeded", 429);
    }
  }
}
export const limits = {
  list: operation(
    "admin:read",
    "List the active project-wide rate limits.",
    z.strictObject({}),
    {},
    async (ctx) =>
      rules(ctx.database)
        .find({ owner: ctx.owner }, { projection: { owner: 0, _id: 0 } })
        .toArray(),
  ),
  save: operation(
    "admin:write",
    "Set a per-dimension fixed window across this project.",
    rule,
    { dimension: "key", limit: 100, seconds: 60 },
    async (ctx, i) => {
      await rules(ctx.database).updateOne(
        { _id: JSON.stringify([ctx.owner, i.dimension]) },
        { $set: { owner: ctx.owner, ...i } },
        { upsert: true },
      );
      return { saved: true };
    },
  ),
  remove: operation(
    "admin:write",
    "Remove one rate limit from the project.",
    z.strictObject({ dimension }),
    { dimension: "key" },
    async (ctx, i) => ({
      removed:
        (await rules(ctx.database).deleteOne({ _id: JSON.stringify([ctx.owner, i.dimension]) }))
          .deletedCount === 1,
    }),
  ),
  consume: operation(
    "rate-limiter:write",
    "Charge a named application bucket and return remaining capacity.",
    z.strictObject({ subject: key, limit: rule.shape.limit, seconds: rule.shape.seconds }),
    { subject: "checkout", limit: 10, seconds: 60 },
    (ctx, i) =>
      consume(
        ctx.database,
        JSON.stringify([ctx.owner, ctx.namespace]),
        { ...i, dimension: "key" },
        i.subject,
      ),
  ),
};
