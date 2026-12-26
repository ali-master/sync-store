import * as z from "zod";
import { type Context, operation } from "./operation";
function room({ database }: Context) {
  return database.native.collection<{
    _id: string;
    owner: string;
    namespace: string;
    member: string;
    expiresAt: Date;
    state: string;
    position?: number;
  }>("service_presence");
}
function identity({ owner, namespace, actor, subject }: Context) {
  const member = subject ?? actor;
  return { _id: JSON.stringify([owner, namespace, actor, member]), owner, namespace, member };
}
export const presence = {
  list: operation(
    "presence:read",
    "List up to 100 active members in this room.",
    z.strictObject({}),
    {},
    async (ctx) =>
      room(ctx)
        .find(
          { owner: ctx.owner, namespace: ctx.namespace, expiresAt: { $gt: new Date() } },
          { projection: { _id: 0, member: 1, state: 1, position: 1, expiresAt: 1 } },
        )
        .sort({ expiresAt: -1 })
        .limit(100)
        .toArray(),
  ),
  heartbeat: operation(
    "presence:write",
    "Announce your authenticated identity in a room for 45 seconds.",
    z.strictObject({
      state: z.enum(["online", "typing", "editing", "away"]),
      position: z.number().int().nonnegative().optional(),
    }),
    { state: "online" },
    async (ctx, i) => {
      const expiresAt = new Date(Date.now() + 45000);
      await room(ctx).replaceOne(
        { _id: identity(ctx)._id },
        { ...identity(ctx), ...i, expiresAt },
        { upsert: true },
      );
      return { expiresAt };
    },
  ),
  leave: operation(
    "presence:write",
    "Remove your own presence in this room.",
    z.strictObject({}),
    {},
    async (ctx) => ({ left: (await room(ctx).deleteOne(identity(ctx))).deletedCount === 1 }),
  ),
};
