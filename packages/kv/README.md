# @usex/sync-store-kv

Store JSON in a shared namespace from a trusted Node.js or Bun backend. Provision a Sync Store application key with the `kv:read` and `kv:write` scopes and keep it in your server environment.

```ts
import { createKV } from "@usex/sync-store-kv";

const kv = createKV({
  serverUrl: process.env.SYNC_STORE_URL!,
  apiKey: process.env.SYNC_STORE_API_KEY!,
  namespace: "catalog",
});

await kv.put("product/42", { stock: 7 }, { ttlSeconds: 300 });
const product = await kv.get<{ stock: number }>("product/42");
console.log(product?.value.stock);

let cursor: string | undefined;
do {
  const page = await kv.list({ prefix: "product/", limit: 50, cursor });
  for (const { key, expiresAt } of page.keys) console.log(key, expiresAt);
  cursor = page.nextCursor ?? undefined;
} while (cursor !== undefined);

const { deleted } = await kv.delete("product/42");
```

Each put replaces the value and expiry atomically. Omit `ttlSeconds` for permanent storage or supply a whole number from 1 to 31,536,000. Expired and missing keys return `null` on get. A stored JSON `null` returns a record with `value: null`. Delete returns whether a live record existed.

Namespaces start with an ASCII letter or digit and permit letters, digits, hyphens and underscores up to 64 characters. Keys allow up to 128 UTF-8 bytes. Empty keys, control characters, lone surrogates, `.` and `..` are invalid. Values support up to 256 KiB of serialized JSON and 64 levels of nesting. A page contains up to 100 keys in binary order and includes expiry metadata. Keep the same prefix across pages. Each page reflects live data at the time of its request.

Use an HTTPS API origin or versioned API base path. Local development supports HTTP on loopback. Set `postQuantumPublicKey` to the server's pinned X-Wing public key to encrypt requests and responses with the configured server. Keys are isolated by tenant, project and namespace.

`getMany<T>(keys)` reads up to 32 keys from the same namespace in a single request. Results follow the input order, including duplicates. A missing or expired key returns `null`; a stored JSON null returns a record with `value: null`. The combined JSON values may use up to 512 KiB, counting repeated keys. Larger requests return HTTP 413 and can be split into smaller batches. The endpoint uses `POST /api/v1/kv/:namespace/keys` with `{ "keys": ["product/42", "product/43"] }` and returns `{ entries }` within the API response payload. It requires `kv:read`, read access, and an allowed HTTP POST method.
