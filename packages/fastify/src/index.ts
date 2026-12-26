import type { ServerStorageClient } from "@usex/sync-store-sdk/server";
type Authenticate<R> = (request: R) => Promise<{ userId: string; branch?: string } | null>;
export function sessionHandler<Request>(
  client: ServerStorageClient,
  authenticate: Authenticate<Request>,
) {
  return async (
    request: Request,
    reply: { header: (name: string, value: string) => unknown; code: (status: number) => unknown },
  ) => {
    reply.header("Cache-Control", "private, no-store");
    const identity = await authenticate(request);
    if (!identity) {
      reply.code(401);
      return { message: "Sign in required" };
    }
    return client.clientSession(identity.userId, identity.branch);
  };
}
