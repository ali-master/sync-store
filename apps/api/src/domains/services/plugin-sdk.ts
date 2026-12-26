import { createPublicKey, verify } from "node:crypto";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation, type Context } from "./operation";

const instruction = z.tuple([z.enum(["add", "subtract", "multiply"]), z.int().min(0).max(63)]);
const manifest = z.strictObject({
  name: identifier,
  version: z.int().positive(),
  widget: z.enum(["number", "percent"]),
  program: z.array(instruction).min(1).max(16),
});
const artifact = manifest.extend({ signature: z.string().length(88) });
type Plugin = z.infer<typeof artifact>;
const rows = (ctx: Context) =>
  ctx.database.native.collection<
    Plugin & { _id: string; owner: string; namespace: string; revokedAt?: Date }
  >("signed_plugins");
const id = (ctx: Context, v: { name: string; version: number }) =>
  JSON.stringify([ctx.owner, ctx.namespace, v.name, v.version]);
function authenticate(v: Plugin) {
  const pem = process.env.PLUGIN_PUBLIC_KEY;
  if (!pem) throw new ForbiddenException("Plugin registry disabled");
  const key = createPublicKey(pem);
  if (
    key.asymmetricKeyType !== "ed25519" ||
    !verify(
      null,
      Buffer.from(JSON.stringify(["sync-store-plugin-v1", v.name, v.version, v.widget, v.program])),
      key,
      Buffer.from(v.signature, "base64"),
    )
  )
    throw new ForbiddenException("Invalid plugin signature");
}
/** Emit a straight-line i32 function. Plugins cannot supply imports, memory, branches or calls. */
declare const WebAssembly: {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: Record<string, unknown> };
};
function execute(v: Plugin, value: number) {
  const op = { add: 0x6a, subtract: 0x6b, multiply: 0x6c };
  const code = [0, 32, 0, ...v.program.flatMap(([name, n]) => [65, n, op[name]]), 11];
  const bytes = new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    6,
    1,
    96,
    1,
    127,
    1,
    127,
    3,
    2,
    1,
    0,
    7,
    7,
    1,
    3,
    114,
    117,
    110,
    0,
    0,
    10,
    code.length + 2,
    1,
    code.length,
    ...code,
  ]);
  const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  return (instance.exports.run as (x: number) => number)(value);
}
export const plugin_sdk = {
  register: operation(
    "admin:write",
    "Verify a signed immutable arithmetic widget",
    artifact,
    {
      name: "double",
      version: 1,
      widget: "number",
      program: [["multiply", 2]],
      signature: "0".repeat(88),
    },
    async (ctx, v) => {
      authenticate(v);
      try {
        await rows(ctx).insertOne({
          ...v,
          owner: ctx.owner,
          namespace: ctx.namespace,
          _id: id(ctx, v),
        });
      } catch (e) {
        if ((e as { code?: number }).code === 11000) throw new ConflictException();
        throw e;
      }
      return { name: v.name, version: v.version };
    },
  ),
  revoke: operation(
    "admin:write",
    "Permanently disable a signed plugin version",
    z.strictObject({ name: identifier, version: z.int().positive() }),
    { name: "double", version: 1 },
    async (ctx, v) => {
      const res = await rows(ctx).updateOne(
        { _id: id(ctx, v), revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } },
      );
      return { revoked: res.modifiedCount === 1 };
    },
  ),
  list: operation(
    "admin:read",
    "Review up to 100 signed widget versions",
    z.strictObject({}),
    {},
    async (ctx) =>
      rows(ctx)
        .find(
          { owner: ctx.owner, namespace: ctx.namespace },
          { projection: { name: 1, version: 1, widget: 1, revokedAt: 1, _id: 0 } },
        )
        .limit(100)
        .toArray(),
  ),
  run: operation(
    "plugin-sdk:read",
    "Run a signed, bounded WebAssembly widget",
    z.strictObject({
      name: identifier,
      version: z.int().positive(),
      value: z.int().min(-2147483648).max(2147483647),
    }),
    { name: "double", version: 1, value: 20 },
    async (ctx, v) => {
      const row = await rows(ctx).findOne({ _id: id(ctx, v), revokedAt: { $exists: false } });
      if (!row) throw new NotFoundException();
      const plugin = artifact.parse({
        name: v.name,
        version: v.version,
        widget: row.widget,
        program: row.program,
        signature: row.signature,
      });
      authenticate(plugin);
      return { widget: plugin.widget, value: execute(plugin, v.value) };
    },
  ),
};
