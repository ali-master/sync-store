import { PayloadTooLargeException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation } from "./operation";
const entry = z.tuple([identifier, z.json()]);
const snapshot = z.strictObject({
  kv: z.array(entry).max(256),
  queues: z.array(z.tuple([identifier, z.array(z.json()).max(128)])).max(64),
  objects: z.array(entry).max(128),
});
const sample = {
  kv: [["theme", "dark"] as [string, string]],
  queues: [["jobs", [1]] as [string, number[]]],
  objects: [],
};
export const emulator = {
  fixture: operation(
    "admin:read",
    "Download a synthetic offline fixture",
    z.strictObject({}),
    {},
    async () => sample,
  ),
  validate: operation(
    "admin:read",
    "Check fixture structure without writing live data",
    snapshot,
    sample,
    async (_, v) => {
      const bytes = Buffer.byteLength(JSON.stringify(v));
      if (bytes > 262144) throw new PayloadTooLargeException();
      return {
        bytes,
        keys: v.kv.length,
        jobs: v.queues.reduce((sum, [, items]) => sum + items.length, 0),
        objects: v.objects.length,
      };
    },
  ),
};
