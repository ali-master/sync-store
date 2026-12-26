import {
  ServerStorageClient,
  ServerStorageError,
  type ServerStorageOptions,
} from "@usex/sync-store-sdk/server";

export { ServerStorageError, type ServerStorageOptions } from "@usex/sync-store-sdk/server";

export interface KvOptions extends ServerStorageOptions {
  namespace: string;
}

export interface KvKey {
  key: string;
  expiresAt: string | null;
}

export interface KvEntry<T> extends KvKey {
  value: T;
}

export interface KvPage {
  keys: KvKey[];
  nextCursor: string | null;
}

function keyPart(value: string) {
  if (
    typeof value !== "string" ||
    Buffer.byteLength(value) > 128 ||
    /[\u0000-\u001f\u007f-\u009f\p{Cs}]/u.test(value)
  )
    throw new TypeError("Invalid KV key or prefix");
  return value;
}

function keyPath(key: string) {
  if (!key || key === "." || key === "..") throw new TypeError("Invalid KV key");
  return encodeURIComponent(keyPart(key));
}

/** Server-side client bound to one namespace in the authenticated project. */
export class KV {
  private readonly client: ServerStorageClient;
  private readonly path: string;

  constructor(options: KvOptions) {
    if (
      typeof options.namespace !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(options.namespace)
    )
      throw new TypeError("Invalid KV namespace");
    this.client = new ServerStorageClient(options);
    this.path = `/kv/${options.namespace}/keys`;
  }

  async get<T = unknown>(key: string): Promise<KvEntry<T> | null> {
    try {
      return await this.client.request<KvEntry<T>>("GET", `${this.path}/${keyPath(key)}`);
    } catch (error) {
      if (error instanceof ServerStorageError && error.status === 404) return null;
      throw error;
    }
  }

  async getMany<T = unknown>(keys: readonly string[]): Promise<Array<KvEntry<T> | null>> {
    if (!Array.isArray(keys) || !keys.length || keys.length > 32)
      throw new RangeError("A KV batch must contain 1 to 32 keys");
    for (const key of keys) keyPath(key);
    const { entries } = await this.client.request<{ entries: Array<KvEntry<T> | null> }>(
      "POST",
      this.path,
      { keys },
    );
    return entries;
  }

  put(key: string, value: unknown, options: { ttlSeconds?: number } = {}): Promise<KvKey> {
    const body =
      options.ttlSeconds === undefined ? { value } : { value, ttlSeconds: options.ttlSeconds };
    return this.client.request("PUT", `${this.path}/${keyPath(key)}`, body);
  }

  delete(key: string): Promise<{ deleted: boolean }> {
    return this.client.request("DELETE", `${this.path}/${keyPath(key)}`);
  }

  list(options: { prefix?: string; cursor?: string; limit?: number } = {}): Promise<KvPage> {
    const query = new URLSearchParams();
    if (options.prefix !== undefined) query.set("prefix", keyPart(options.prefix));
    if (options.cursor !== undefined) query.set("cursor", keyPart(options.cursor));
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    return this.client.request("GET", this.path + (query.size ? "?" + query : ""));
  }
}

export function createKV(options: KvOptions): KV {
  return new KV(options);
}
