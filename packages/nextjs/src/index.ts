import type { ServerStorageClient } from "@usex/sync-store-sdk/server";
type Authenticate<R> = (request: R) => Promise<{ userId: string; branch?: string } | null>;
export function sessionRoute(client: ServerStorageClient, authenticate: Authenticate<Request>) {
  return async function GET(request: Request) {
    const identity = await authenticate(request);
    const headers = { "Cache-Control": "private, no-store" };
    if (!identity) return new Response(null, { status: 401, headers });
    return Response.json(await client.clientSession(identity.userId, identity.branch), { headers });
  };
}
