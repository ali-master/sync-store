import { BadRequestException } from "@nestjs/common";
import type { Database } from "../../modules/db";
import type { QueuesService } from "../queues/queues.service";
import * as z from "zod";

export const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
export const key = z.string().min(1).max(128);
export const ttl = z
  .number()
  .int()
  .min(1)
  .max(86400 * 30);
export type Context = {
  backups: import("../project-backups/project-backups.service").ProjectBackupsService;
  database: Database;
  queues: QueuesService;
  owner: string;
  namespace: string;
  subject?: string;
  actor: string;
  via?: "api" | "admin" | "mcp";
  operator?: string;
  tenant: string | null;
  project: string;
};
export type Operation = {
  scope: string;
  description: string;
  schema: z.ZodObject;
  sample: Record<string, unknown>;
  read: boolean;
  run: (ctx: Context, body: unknown) => Promise<unknown>;
};
export function operation<T extends z.ZodObject>(
  scope: string,
  description: string,
  schema: T,
  sample: z.input<T>,
  handler: (ctx: Context, input: z.output<T>) => Promise<unknown>,
): Operation {
  return {
    scope,
    description,
    schema,
    sample,
    read: scope.endsWith(":read"),
    async run(ctx, body) {
      const result = schema.safeParse(body);
      if (!result.success)
        throw new BadRequestException(
          result.error.issues.map((i) => i.path.join(".") + " " + i.message).join(", "),
        );
      return handler(ctx, result.data);
    },
  };
}
