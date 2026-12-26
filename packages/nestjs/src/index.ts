import type { ServerStorageClient } from "@usex/sync-store-sdk/server";
type Authenticate<R> = (request: R) => Promise<{ userId: string; branch?: string } | null>;
export function sessionProvider<Request>(
  client: ServerStorageClient,
  authenticate: Authenticate<Request>,
) {
  return {
    provide: "SYNC_STORE_SESSION",
    useValue: async (
      request: Request,
      response: { header: (name: string, value: string) => unknown },
    ) => {
      response.header("Cache-Control", "private, no-store");
      const identity = await authenticate(request);
      if (!identity) return null;
      return client.clientSession(identity.userId, identity.branch);
    },
  };
}
