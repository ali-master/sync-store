import { ForbiddenException, HttpException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";

const settings = z.strictObject({
  keyId: identifier,
  perMinute: z.int().min(1).max(10000),
  blockSuspicious: z.boolean(),
});
const sample = { keyId: "agent", perMinute: 60, blockSuspicious: true };
type Policy = z.infer<typeof settings> & { _id: string };
type Bucket = { _id: string; count: number; expires: Date };
type Db = Context["database"];
const policies = (db: Db) => db.native.collection<Policy>("gateway_policies");
const buckets = (db: Db) => db.native.collection<Bucket>("gateway_windows");
function inspect(input: unknown) {
  const text = JSON.stringify(input ?? null)
    .normalize("NFKC")
    .toLowerCase();
  const signals = [
    "ignore previous instructions",
    "ignore all previous",
    "reveal the system prompt",
    "<|im_start|>",
    "-----begin private key-----",
    "authorization: bearer ",
  ].filter((value) => text.includes(value));
  return {
    suspicious: signals.length > 0,
    signals: signals.length,
    bytes: Buffer.byteLength(text),
  };
}
export async function admitTool(db: Db, owner: string, keyId: string, input: unknown) {
  const id = JSON.stringify([owner, keyId]);
  const rule = await policies(db).findOne({ _id: id });
  if (!rule) return;
  const window = Math.floor(Date.now() / 60000);
  const row = await buckets(db).findOneAndUpdate(
    { _id: JSON.stringify([id, window]) },
    { $inc: { count: 1 }, $setOnInsert: { expires: new Date((window + 1) * 60000) } },
    { upsert: true, returnDocument: "after" },
  );
  if (!row || row.count > rule.perMinute) throw new HttpException("Agent budget exhausted", 429);
  if (rule.blockSuspicious && inspect(input).suspicious)
    throw new ForbiddenException("Gateway policy denied input");
}
export const mcp_gateway = {
  discover: operation(
    "admin:read",
    "Inspect registered routes by prefix",
    z.strictObject({ prefix: z.string().max(64) }),
    { prefix: "database-" },
    async (_, v) => {
      const { catalog } = await import("../mcp/control");
      return catalog.filter((r) => r.name.startsWith(v.prefix));
    },
  ),
  replay: operation(
    "admin:read",
    "Re-evaluate captured inputs against security checks without dispatch or side effects",
    z.strictObject({ inputs: z.array(z.json()).min(1).max(32) }),
    { inputs: [{ message: "hello" }] },
    async (_, v) => v.inputs.map(inspect),
  ),
  simulate: operation(
    "admin:read",
    "Evaluate sample input without invoking a tool",
    z.strictObject({ input: z.json() }),
    { input: { message: "hello" } },
    async (_, v) => inspect(v.input),
  ),
  policy: operation(
    "admin:write",
    "Set a per-key tool budget and input checks",
    settings,
    sample,
    async (ctx, v) => {
      if (ctx.via === "mcp" && ctx.actor === v.keyId)
        throw new ForbiddenException("Use an independent administrator");
      await policies(ctx.database).replaceOne({ _id: JSON.stringify([ctx.owner, v.keyId]) }, v, {
        upsert: true,
      });
      return v;
    },
  ),
};
