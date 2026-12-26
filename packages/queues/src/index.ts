import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export { ServerStorageError, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export interface QueueDelivery<T> {
  id: string;
  value: T;
  attempt: number;
  lease: string;
  leaseExpiresAt: string;
}
export class Queue<T> {
  private readonly client: ServerStorageClient;
  private readonly path: string;
  constructor(options: ServerStorageOptions & { name: string }) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(options.name) ||
      typeof options.name !== "string"
    )
      throw new TypeError("Invalid queue name");
    this.path = "/queues/" + options.name;
    this.client = new ServerStorageClient(options);
  }
  failed() {
    return this.client.request<Array<{ id: string; attempt: number; failedAt: string }>>(
      "POST",
      "/services/" + this.path.slice(8) + "/dead-letters/list",
      {},
    );
  }
  redrive(id: string) {
    return this.client.request(
      "POST",
      "/services/" + this.path.slice(8) + "/dead-letters/redrive",
      { id },
    );
  }
  discard(id: string) {
    return this.client.request(
      "POST",
      "/services/" + this.path.slice(8) + "/dead-letters/discard",
      { id },
    );
  }
  send(
    value: T,
    options: { delaySeconds?: number; maxAttempts?: number } = {},
  ): Promise<{ id: string; availableAt: string }> {
    return this.client.request("POST", this.path + "/messages", { ...options, value });
  }
  claim(options: { visibilitySeconds?: number } = {}): Promise<QueueDelivery<T> | null> {
    return this.client.request("POST", this.path + "/claims", options);
  }
  ack({ id, lease }: Pick<QueueDelivery<T>, "id" | "lease">): Promise<{ acknowledged: true }> {
    return this.client.request("POST", this.path + "/messages/" + encodeURIComponent(id) + "/ack", {
      lease,
    });
  }
  retry(
    { id, lease }: Pick<QueueDelivery<T>, "id" | "lease">,
    delaySeconds = 1,
  ): Promise<{ released: true }> {
    return this.client.request(
      "POST",
      this.path + "/messages/" + encodeURIComponent(id) + "/retry",
      { lease, delaySeconds },
    );
  }
}
