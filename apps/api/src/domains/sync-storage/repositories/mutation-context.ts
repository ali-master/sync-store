import { protectsTenant } from "../../../modules/db/value-cipher";
import { storageTenant } from "../services/access-policy";
import { openReceiptResult, sealReceiptResult } from "./receipt-cipher";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { BadRequestException, ConflictException } from "@nestjs/common";
import type { ClientSession } from "mongodb";
import type { Database } from "@root/modules/db";
import { metrics } from "../../metrics/metrics.service";

export const mutationSession = new AsyncLocalStorage<ClientSession>();

/** Storage and history remain atomic even for clients that do not supply a request ID. */
export async function inMutation<T>(database: Database, work: () => Promise<T>): Promise<T> {
  if (mutationSession.getStore()) return work();
  const session = database.client.startSession();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await session.withTransaction(() => mutationSession.run(session, work), {
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority", j: true },
        })) as T;
      } catch (error) {
        // Concurrent first writes can race to initialize the same branch or storage key.
        if ((error as { code?: number }).code !== 11000 || attempt >= 4) throw error;
      }
    }
  } finally {
    await session.endSession();
  }
}

/** Normalize JSON object order so equivalent retries share a fingerprint. */
function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}

/** Commit the receipt, storage mutation and embedded outbox together across replicas. */
export function runMutation<T>(
  database: Database,
  userId: string,
  requestId: string | undefined,
  payload: unknown,
  work: () => Promise<T>,
): Promise<T> {
  return metrics.mutation(payload, () => receipted(database, userId, requestId, payload, work));
}

export async function receipted<T>(
  database: Database,
  userId: string,
  requestId: string | undefined,
  payload: unknown,
  work: () => Promise<T>,
  retention?: { collection: string; seconds: number; tenant: string },
): Promise<T> {
  if (requestId === undefined) return inMutation(database, work);
  if (typeof requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId))
    throw new BadRequestException("Invalid Idempotency-Key (1–128 ASCII identifier characters)");
  const tenant = retention?.tenant ?? storageTenant(userId);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(canonical(payload)))
    .digest("hex");
  const receipts = database.native.collection<{
    _id: string;
    fingerprint: string;
    result: T | null;
    expiresAt?: Date;
    sealedResult?: string;
  }>(retention?.collection ?? "mutation_receipts");
  const id = JSON.stringify([userId, requestId]);
  const session = database.client.startSession();
  try {
    // A unique receipt serializes concurrent requests, including different keys and clear operations.
    for (let attempt = 0; ; attempt++) {
      // Counted once the transaction commits; a retried transaction decides again.
      let replayed = false;
      try {
        const result = (await session.withTransaction(
          async () => {
            const receipt = await receipts.findOne({ _id: id }, { session });
            replayed = Boolean(receipt);
            if (receipt) {
              if (receipt.fingerprint !== fingerprint) {
                metrics.idempotency.inc({ result: "mismatch" });
                throw new ConflictException("Idempotency-Key already used for another operation");
              }
              return receipt.sealedResult === undefined
                ? receipt.result
                : (openReceiptResult(tenant, receipt.sealedResult) as T);
            }
            await receipts.insertOne(
              {
                _id: id,
                fingerprint,
                result: null,
                ...(retention && { expiresAt: new Date(Date.now() + retention.seconds * 1000) }),
              },
              { session },
            );
            const result = await mutationSession.run(session, work);
            await receipts.updateOne(
              { _id: id },
              {
                $set: protectsTenant(tenant)
                  ? { result: null, sealedResult: sealReceiptResult(tenant, result) }
                  : { result: result ?? null },
              },
              { session },
            );
            return result;
          },
          { readConcern: { level: "snapshot" }, writeConcern: { w: "majority", j: true } },
        )) as T;
        metrics.idempotency.inc({ result: replayed ? "replay" : "first" });
        return result;
      } catch (error) {
        if ((error as { code?: number }).code !== 11000 || attempt >= 4) throw error;
      }
    }
  } finally {
    await session.endSession();
  }
}
