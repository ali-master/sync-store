import Ajv, { type ValidateFunction } from "ajv";
import { BadRequestException, ConflictException } from "@nestjs/common";
import * as z from "zod";
import type { Database } from "../../modules/db";
import { operation, identifier } from "./operation";
import { mutationSession } from "../sync-storage/repositories/mutation-context";

const field = z.enum(["string", "integer", "number", "boolean", "null", "object", "array"]);
const definition = z.strictObject({
  type: z.literal("object"),
  properties: z.record(
    z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
    z.strictObject({ type: field }),
  ),
  required: z.array(identifier).max(64),
  additionalProperties: z.boolean(),
});
const sample = {
  type: "object" as const,
  properties: { stock: { type: "integer" as const } },
  required: ["stock"],
  additionalProperties: false,
};
type Revision = { version: number; schema: z.output<typeof definition> };
type Registry = { _id: string; versions: Revision[]; version: number };
const table = (db: Database) => db.native.collection<Registry>("service_schemas");
const validators = new Map<string, ValidateFunction>();
const ajv = new Ajv({ addUsedSchema: false, ownProperties: true, strict: true });
function compile(schema: Revision["schema"]) {
  if (Object.keys(schema.properties).length > 64)
    throw new BadRequestException("At most 64 fields");
  const id = JSON.stringify(schema);
  let validator = validators.get(id);
  if (!validator) {
    try {
      validator = ajv.compile(schema);
    } catch {
      throw new BadRequestException("Invalid object schema");
    }
    if (validators.size >= 256) validators.clear();
    validators.set(id, validator);
  }
  return validator;
}
export async function assertSchema(db: Database, owner: string, namespace: string, value: unknown) {
  const row = await table(db).findOne(
    { _id: JSON.stringify([owner, namespace]) },
    { projection: { versions: { $slice: -1 } }, session: mutationSession.getStore() },
  );
  if (row && !compile(row.versions[0].schema)(value))
    throw new BadRequestException("Value violates schema version " + row.version);
}
export const schema = {
  history: operation(
    "schema:read",
    "Read the retained object schema versions for a KV namespace.",
    z.strictObject({}),
    {},
    async (ctx) =>
      (await table(ctx.database).findOne({ _id: JSON.stringify([ctx.owner, ctx.namespace]) }))
        ?.versions ?? [],
  ),
  publish: operation(
    "schema:write",
    "Activate a flat JSON object schema using the current version.",
    z.strictObject({ schema: definition, expectedVersion: z.number().int().nonnegative() }),
    { schema: sample, expectedVersion: 0 },
    async (ctx, i) => {
      compile(i.schema);
      const version = i.expectedVersion + 1;
      try {
        const result = await table(ctx.database).updateOne(
          { _id: JSON.stringify([ctx.owner, ctx.namespace]), version: i.expectedVersion },
          {
            $set: { version },
            $push: { versions: { $each: [{ version, schema: i.schema }], $slice: -20 } },
          },
          { upsert: i.expectedVersion === 0 },
        );
        if (result.matchedCount || result.upsertedCount) return { version };
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
      throw new ConflictException("Reload the schema history before publishing");
    },
  ),
  validate: operation(
    "schema:read",
    "Validate a candidate against the active KV schema without saving it.",
    z.strictObject({ value: z.json() }),
    { value: { stock: 2 } },
    async (ctx, i) => {
      await assertSchema(ctx.database, ctx.owner, ctx.namespace, i.value);
      return { valid: true };
    },
  ),
};
