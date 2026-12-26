import type { ServerStorageClient } from "@usex/sync-store-sdk/server";
type Authenticate<R> = (request: R) => Promise<{ userId: string; branch?: string } | null>;
export function sessionHandler<
  Context extends {
    header: (name: string, value: string) => void;
    json: (body: object, status: 200 | 401) => Response;
  },
>(client: ServerStorageClient, authenticate: Authenticate<Context>) {
  return async (ctx: Context) => {
    ctx.header("Cache-Control", "private, no-store");
    const identity = await authenticate(ctx);
    if (!identity) return ctx.json({ message: "Sign in required" }, 401);
    return ctx.json(await client.clientSession(identity.userId, identity.branch), 200);
  };
}
