import * as z from "zod";
import { PayloadTooLargeException } from "@nestjs/common";
import { inMutation, mutationSession } from "../sync-storage/repositories/mutation-context";
import { sealValue, openValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { encodeStorageJson } from "../server-storage/json";
import { operation } from "./operation";
export const pubsub = {
  publish: operation(
    "pubsub:write",
    "Publish JSON to the selected channel with one hour of replay.",
    z.strictObject({ value: z.json() }),
    { value: { message: "hello" } },
    async (ctx, i) => {
      const text = encodeStorageJson(i.value, "Channel event");
      if (Buffer.byteLength(text) > 16384) throw new PayloadTooLargeException();
      const json = sealValue(tenantOfOwner(ctx.owner), text);
      const { database, owner, namespace } = ctx;
      return inMutation(database, async () => {
        const session = mutationSession.getStore();
        const counter = await database.native
          .collection<{ _id: string; seq: number }>("channel_sequences")
          .findOneAndUpdate(
            { _id: JSON.stringify([owner, namespace]) },
            { $inc: { seq: 1 } },
            { upsert: true, returnDocument: "after", session },
          );
        const seq = counter!.seq;
        await database.native
          .collection("channel_events")
          .insertOne(
            { owner, namespace, seq, json, expiresAt: new Date(Date.now() + 3600000) },
            { session },
          );
        return { seq };
      });
    },
  ),
  read: operation(
    "pubsub:read",
    "Read up to 32 ordered messages after a sequence number.",
    z.strictObject({ after: z.number().int().nonnegative() }),
    { after: 0 },
    async ({ database, owner, namespace }, i) => {
      const rows = await database.native
        .collection("channel_events")
        .find({ owner, namespace, seq: { $gt: i.after }, expiresAt: { $gt: new Date() } })
        .sort({ seq: 1 })
        .limit(32)
        .toArray();
      return rows.map((row) => ({
        seq: row.seq,
        value: JSON.parse(openValue(tenantOfOwner(owner), row.json)),
      }));
    },
  ),
};
