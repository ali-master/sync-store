import {
  ServerStorageClient,
  ServerStorageError,
  type ServerStorageOptions,
} from "@usex/sync-store-sdk/server";

export { ServerStorageError, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export type DurableObjectSnapshot<T> = {
  id: string;
  version: number;
  updatedAt: string | null;
} & ({ exists: true; value: T } | { exists: false; value: null });

export interface DurableWriteOptions {
  idempotencyKey?: string;
}

export interface DurableObjectPage {
  items: Array<{ id: string; version: number; updatedAt: string }>;
  nextCursor: string | null;
}

export type DurableObjectChange<T> = { value: T; delete?: never } | { delete: true; value?: never };

function name(value: string) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value))
    throw new TypeError("Invalid durable object namespace or id");
  return value;
}

export class DurableObjects {
  private readonly client: ServerStorageClient;

  constructor(options: ServerStorageOptions) {
    this.client = new ServerStorageClient(options);
  }

  namespace<T = unknown>(namespace: string): DurableObjectNamespace<T> {
    return new DurableObjectNamespace<T>(this.client, namespace);
  }
}

export class DurableObjectNamespace<T> {
  private readonly path: string;

  constructor(
    private readonly client: ServerStorageClient,
    namespace: string,
  ) {
    this.path = `/durable-objects/${name(namespace)}/objects`;
  }

  list(options: { after?: string; limit?: number } = {}): Promise<DurableObjectPage> {
    const query = new URLSearchParams();
    if (options.after !== undefined) query.set("after", name(options.after));
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    return this.client.request("GET", this.path + (query.size ? "?" + query : ""));
  }

  get(id: string): Promise<DurableObjectSnapshot<T>> {
    return this.client.request("GET", `${this.path}/${name(id)}`);
  }

  put(
    id: string,
    value: T,
    expectedVersion: number,
    options: DurableWriteOptions = {},
  ): Promise<DurableObjectSnapshot<T>> {
    return this.client.request(
      "PUT",
      `${this.path}/${name(id)}`,
      { expectedVersion, value },
      options.idempotencyKey,
    );
  }

  delete(
    id: string,
    expectedVersion: number,
    options: DurableWriteOptions = {},
  ): Promise<DurableObjectSnapshot<T>> {
    return this.client.request(
      "DELETE",
      `${this.path}/${name(id)}?expectedVersion=${encodeURIComponent(String(expectedVersion))}`,
      undefined,
      options.idempotencyKey,
    );
  }

  /** Rerun a local handler after a conflicting write. External side effects belong after success. */
  async transaction(
    id: string,
    handler: (
      current: DurableObjectSnapshot<T>,
    ) => DurableObjectChange<T> | Promise<DurableObjectChange<T>>,
    { maxAttempts = 5 }: { maxAttempts?: number } = {},
  ): Promise<DurableObjectSnapshot<T>> {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20)
      throw new RangeError("maxAttempts must be between 1 and 20");
    for (let attempt = 1; ; attempt++) {
      const current = await this.get(id);
      const change = await handler(current);
      try {
        return change.delete
          ? await this.delete(id, current.version)
          : await this.put(id, change.value, current.version);
      } catch (error) {
        if (
          !(error instanceof ServerStorageError) ||
          error.status !== 409 ||
          attempt >= maxAttempts
        )
          throw error;
        // Jitter keeps concurrent workers from immediately contending on the same revision again.
        await new Promise((resolve) =>
          setTimeout(resolve, Math.random() * Math.min(100, 4 * 2 ** attempt)),
        );
      }
    }
  }
}
