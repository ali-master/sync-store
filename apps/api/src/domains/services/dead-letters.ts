import * as z from "zod";
import { operation } from "./operation";
const job = z.strictObject({ id: z.uuid() });
const sample = { id: "00000000-0000-4000-8000-000000000000" };
export const deadLetters = {
  list: operation(
    "dead-letters:read",
    "Inspect failed job IDs, attempts and timestamps without payloads.",
    z.strictObject({}),
    {},
    ({ queues, owner, namespace }) => queues.failed(owner, namespace),
  ),
  redrive: operation(
    "dead-letters:write",
    "Retry a terminal job with a fresh attempt budget.",
    job,
    sample,
    ({ queues, owner, namespace }, i) => queues.resolveFailed(owner, namespace, i.id, false),
  ),
  discard: operation(
    "dead-letters:write",
    "Permanently remove a terminal job after review.",
    job,
    sample,
    ({ queues, owner, namespace }, i) => queues.resolveFailed(owner, namespace, i.id, true),
  ),
};
