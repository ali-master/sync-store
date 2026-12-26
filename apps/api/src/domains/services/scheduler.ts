import { CronTime } from "cron";
import * as z from "zod";
import { BadRequestException } from "@nestjs/common";
import type { Database } from "../../modules/db";
import type { QueuesService } from "../queues/queues.service";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { identifier, operation } from "./operation";

type Schedule = {
  _id: string;
  owner: string;
  namespace: string;
  name: string;
  cron: string;
  zone: string;
  next: Date;
  last?: Date;
  runs: number;
};
function next(cron: string, zone: string) {
  try {
    return new CronTime(cron, zone).sendAt().toJSDate();
  } catch {
    throw new BadRequestException("Invalid cron expression or time zone");
  }
}
function schedules(db: Database) {
  return db.native.collection<Schedule>("service_schedules");
}
export async function dispatchSchedule(db: Database, queues: QueuesService) {
  const due = await schedules(db).findOne({ next: { $lte: new Date() } }, { sort: { next: 1 } });
  if (!due) return;
  await inMutation(db, async () => {
    const session = mutationSession.getStore();
    const result = await schedules(db).updateOne(
      { _id: due._id, next: due.next, cron: due.cron, zone: due.zone },
      { $set: { next: next(due.cron, due.zone), last: due.next }, $inc: { runs: 1 } },
      { session },
    );
    if (!result.matchedCount) return;
    const job = await queues.send(
      due.owner,
      due.namespace,
      { value: { schedule: due.name, scheduledAt: due.next.toISOString() } },
      session,
    );
    await db.native
      .collection("schedule_runs")
      .insertOne(
        {
          owner: due.owner,
          namespace: due.namespace,
          name: due.name,
          at: due.next,
          job: job.id,
          expiresAt: new Date(Date.now() + 30 * 86400000),
        },
        { session },
      );
  });
}
export const scheduler = {
  list: operation(
    "scheduler:read",
    "List the next 100 schedules in a queue.",
    z.strictObject({}),
    {},
    async ({ database, owner, namespace }) =>
      schedules(database)
        .find({ owner, namespace }, { projection: { owner: 0, _id: 0 } })
        .sort({ next: 1 })
        .limit(100)
        .toArray(),
  ),
  save: operation(
    "scheduler:write",
    "Upsert a recurring queue job using five-field cron and an IANA zone.",
    z.strictObject({
      name: identifier,
      cron: z
        .string()
        .max(100)
        .regex(/^\S+(?: +\S+){4}$/),
      zone: z.string().max(80),
    }),
    { name: "daily", cron: "0 9 * * *", zone: "UTC" },
    async ({ database, owner, namespace }, i) => {
      const time = next(i.cron, i.zone);
      await schedules(database).updateOne(
        { _id: JSON.stringify([owner, namespace, i.name]) },
        { $set: { owner, namespace, ...i, next: time }, $setOnInsert: { runs: 0 } },
        { upsert: true },
      );
      return { next: time };
    },
  ),
  remove: operation(
    "scheduler:write",
    "Cancel future runs of a schedule.",
    z.strictObject({ name: identifier }),
    { name: "daily" },
    async ({ database, owner, namespace }, i) => ({
      removed:
        (await schedules(database).deleteOne({ owner, namespace, name: i.name })).deletedCount ===
        1,
    }),
  ),
  history: operation(
    "scheduler:read",
    "Read the 50 most recent scheduled deliveries.",
    z.strictObject({}),
    {},
    async ({ database, owner, namespace }) =>
      database.native
        .collection("schedule_runs")
        .find({ owner, namespace }, { projection: { owner: 0, _id: 0 } })
        .sort({ at: -1 })
        .limit(50)
        .toArray(),
  ),
};
