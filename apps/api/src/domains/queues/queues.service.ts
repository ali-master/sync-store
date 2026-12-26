import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  type OnModuleInit,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Database, InjectDatabase } from "../../modules/db";
import { encodeStorageJson } from "../server-storage/json";

interface Job {
  _id: string;
  owner: string;
  queue: string;
  json: string;
  attempt: number;
  maxAttempts: number;
  availableAt: Date;
  createdAt: Date;
  terminal: boolean;
  lease?: string;
}

function integer(value: unknown, fallback: number, min: number, max: number) {
  const number = value === undefined ? fallback : value;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < min || number > max)
    throw new BadRequestException("Queue option out of range");
  return number;
}

function queueName(value: string) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value))
    throw new BadRequestException("Invalid queue name");
  return value;
}

function object(input: unknown, keys: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k))
  )
    throw new BadRequestException("Invalid queue request");
  return input as Record<string, unknown>;
}

@Injectable()
export class QueuesService implements OnModuleInit {
  constructor(@InjectDatabase() private readonly database: Database) {}
  private get jobs() {
    return this.database.native.collection<Job>("queue_jobs", {
      writeConcern: { w: "majority" },
      readPreference: "primary",
    });
  }
  async onModuleInit() {
    await this.jobs.createIndex({ owner: 1, queue: 1, terminal: 1, availableAt: 1, _id: 1 });
  }
  async send(
    owner: string,
    queue: string,
    body: unknown,
    session?: import("mongodb").ClientSession,
  ) {
    const { value, delaySeconds, maxAttempts } = object(body, [
      "value",
      "delaySeconds",
      "maxAttempts",
    ]);
    const createdAt = new Date();
    const availableAt = new Date(createdAt.getTime() + 1000 * integer(delaySeconds, 0, 0, 2592000));
    const job = {
      _id: randomUUID(),
      owner,
      queue: queueName(queue),
      json: sealValue(tenantOfOwner(owner), encodeStorageJson(value, "Queue message")),
      attempt: 0,
      maxAttempts: integer(maxAttempts, 5, 1, 100),
      createdAt,
      availableAt,
      terminal: false,
    };
    await this.jobs.insertOne(job, { session });
    return { id: job._id, availableAt };
  }

  async claim(owner: string, queue: string, input: unknown) {
    const { visibilitySeconds } = object(input ?? {}, ["visibilitySeconds"]);
    const now = new Date();
    const until = new Date(now.getTime() + 1000 * integer(visibilitySeconds, 60, 1, 3600));
    const lease = randomUUID();
    // The final lease becomes visible in the failed list automatically when it expires, even after a worker crash.
    const job = await this.jobs.findOneAndUpdate(
      {
        owner,
        queue: queueName(queue),
        terminal: false,
        availableAt: { $lte: now },
        $expr: { $lt: ["$attempt", "$maxAttempts"] },
      },
      [
        {
          $set: {
            lease,
            availableAt: until,
            attempt: { $add: ["$attempt", 1] },
            terminal: { $eq: [{ $add: ["$attempt", 1] }, "$maxAttempts"] },
          },
        },
      ],
      { sort: { availableAt: 1, _id: 1 }, returnDocument: "after" },
    );
    return (
      job && {
        id: job._id,
        value: JSON.parse(openValue(tenantOfOwner(owner), job.json)),
        attempt: job.attempt,
        lease,
        leaseExpiresAt: until,
      }
    );
  }
  async settle(owner: string, queue: string, id: string, input: unknown, retry: boolean) {
    const { lease, delaySeconds } = object(input, retry ? ["lease", "delaySeconds"] : ["lease"]);
    if (typeof lease !== "string" || !/^[\da-f-]{36}$/.test(lease))
      throw new BadRequestException("Invalid job lease");
    const now = new Date();
    const where = { _id: id, owner, queue: queueName(queue), lease, availableAt: { $gt: now } };
    if (!retry) {
      if ((await this.jobs.deleteOne(where)).deletedCount) return { acknowledged: true };
    } else {
      const after = new Date(now.getTime() + 1000 * integer(delaySeconds, 1, 0, 86400));
      const result = await this.jobs.updateOne(where, [
        { $set: { availableAt: { $cond: ["$terminal", now, after] } } },
        { $unset: "lease" },
      ]);
      if (result.matchedCount) return { released: true };
    }
    throw new ConflictException("Lease has expired or was already settled");
  }
  async resolveFailed(owner: string, queue: string, id: string, discard: boolean) {
    const where = {
      _id: id,
      owner,
      queue: queueName(queue),
      terminal: true,
      availableAt: { $lte: new Date() },
    };
    const changed = discard
      ? (await this.jobs.deleteOne(where)).deletedCount
      : (
          await this.jobs.updateOne(where, {
            $set: { attempt: 0, terminal: false, availableAt: new Date() },
            $unset: { lease: 1 },
          })
        ).modifiedCount;
    if (!changed) throw new ConflictException("Job is not in the failed queue");
    return { id, discarded: discard };
  }
  async failed(owner: string, queue: string) {
    const rows = await this.jobs
      .find(
        { owner, queue: queueName(queue), terminal: true, availableAt: { $lte: new Date() } },
        { projection: { _id: 1, attempt: 1, createdAt: 1, availableAt: 1 } },
      )
      .sort({ availableAt: -1, _id: -1 })
      .limit(100)
      .toArray();
    return rows.map(({ _id, attempt, createdAt, availableAt }) => ({
      id: _id,
      attempt,
      createdAt,
      failedAt: availableAt,
    }));
  }
}
