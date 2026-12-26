import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyWebhook(secret: string, timestamp: string, body: string, signature: string) {
  if (
    secret.length < 32 ||
    !/^\d{13}$/.test(timestamp) ||
    Math.abs(Date.now() - Number(timestamp)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return false;
  return timingSafeEqual(
    createHmac("sha256", secret)
      .update(timestamp + "." + body)
      .digest(),
    Buffer.from(signature, "hex"),
  );
}
export function webhooks(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const path = "/services/" + encodeURIComponent(options.namespace) + "/webhooks/";
  return {
    history: () => client.request("POST", path + "history", {}),
    retry: (id: string) => client.request("POST", path + "retry", { id }),
  };
}
