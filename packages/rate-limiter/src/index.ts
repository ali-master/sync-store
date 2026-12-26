import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export function rateLimiter(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  return {
    consume: (subject: string, limit: number, seconds: number) =>
      client.request<{ allowed: boolean; remaining: number; reset: number }>(
        "POST",
        "/services/" + encodeURIComponent(options.namespace) + "/rate-limiter/consume",
        { subject, limit, seconds },
      ),
  };
}
