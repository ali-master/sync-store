import { AsyncLocalStorage } from "node:async_hooks";
import { ConflictException, BadRequestException } from "@nestjs/common";
import { MongoServerError, type Db } from "mongodb";

const lifetimeMs = 5 * 60_000;
type Exchange = { digest: string; sentAt: number };
export const encryptedExchange = new AsyncLocalStorage<Exchange>();

/** Reserve authenticated envelopes across all replicas before dispatching the operation. */
export async function admitEncryptedExchange(db: Db, exchange: Exchange) {
  const now = Date.now();
  if (!Number.isSafeInteger(exchange.sentAt) || Math.abs(now - exchange.sentAt) > lifetimeMs)
    throw new BadRequestException("Encrypted request timestamp is outside the five-minute window");
  try {
    await db
      .collection<{ _id: string; expiresAt: Date }>("transport_replays")
      .insertOne(
        { _id: exchange.digest, expiresAt: new Date(exchange.sentAt + lifetimeMs + 60_000) },
        { writeConcern: { w: "majority" } },
      );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000)
      throw new ConflictException("Encrypted request already received");
    throw error;
  }
}
