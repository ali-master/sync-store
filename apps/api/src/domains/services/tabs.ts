import { Controller, Get, Header, Req } from "@nestjs/common";
import * as z from "zod";
import { Database, InjectDatabase } from "../../modules/db";
import { serverStorageOwner, type StoragePrincipal } from "../server-storage/access";
import { ApiKeyAuth } from "../sync-storage/decorators/api-key-auth.decorator";
import { operation } from "./operation";

async function policy(db: Database, owner: string) {
  const row = await db.native
    .collection<{ _id: string; enabled: boolean }>("tab_policies")
    .findOne({ _id: owner });
  return { enabled: row?.enabled ?? true };
}
@Controller("tabs")
export class TabPolicy {
  constructor(@InjectDatabase() private db: Database) {}
  @Get("policy")
  @ApiKeyAuth()
  @Header("Cache-Control", "private, no-store")
  get(@Req() req: StoragePrincipal) {
    return policy(this.db, serverStorageOwner(req));
  }
}
export const tabs = {
  inspect: operation(
    "admin:read",
    "Check whether new shared workers are enabled across this project.",
    z.strictObject({}),
    {},
    (ctx) => policy(ctx.database, ctx.owner),
  ),
  configure: operation(
    "admin:write",
    "Set the startup policy for new SDK shared workers across this project.",
    z.strictObject({ enabled: z.boolean() }),
    { enabled: true },
    async (ctx, i) => {
      await ctx.database.native
        .collection<{ _id: string; enabled: boolean }>("tab_policies")
        .updateOne({ _id: ctx.owner }, { $set: i }, { upsert: true });
      return i;
    },
  ),
};
