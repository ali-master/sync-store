# @usex/sync-store-durable-objects

Store named JSON objects in a Sync Store tenant and project. A write succeeds when the supplied version matches the current version. Use this package in a trusted backend with the `durable-objects:read` and `durable-objects:write` API key scopes.

```ts
import { DurableObjects } from "@usex/sync-store-durable-objects";

const objects = new DurableObjects({
  serverUrl: "https://sync.example.com",
  apiKey: process.env.SYNC_STORE_API_KEY!,
});
const counters = objects.namespace<{ count: number }>("counters");
const result = await counters.transaction("page-views", (current) => ({
  value: { count: (current.value?.count ?? 0) + 1 },
}));
console.log(result.value?.count);
```

Reads, including listings, use majority-committed data on the MongoDB primary. Writes wait for majority acknowledgement. Each page is a separate read and can reflect writes committed between pages.

The handler runs in your process and may execute again if another writer wins. Keep it free of external side effects. The default limit is five attempts. Pass `{ maxAttempts: 1 }` as the third argument to try once, or choose any limit up to 20. A handler exception, timeout, or network failure is returned to the caller. After a lost response, read the object to inspect its latest state before deciding whether to retry.

Use `get(id)`, `put(id, value, expectedVersion)`, and `delete(id, expectedVersion)` for explicit compare-and-swap. A new ID starts at version zero. A delete at version zero on a never-created ID returns the same empty state. Every stored write or deletion increments the version. A deletion keeps the revision as a tombstone, so recreating a deleted object requires its latest revision. JSON `null` is an existing value when `exists` is true. To delete in a transaction, return `{ delete: true }`.

`list({ limit, after })` returns the IDs, versions, and update times of live objects in ascending ID order. Pass `nextCursor` as `after` to continue. Pages contain up to 100 objects and default to 50. Namespace names and IDs use 1–128 ASCII letters, digits, periods, underscores, or hyphens and begin with a letter or digit. Each JSON value may use up to 256 KiB when encoded as UTF-8, with a maximum nesting depth of 64.

To enable application-level transport encryption, supply `postQuantumPublicKey` in the constructor with the public key distributed by your server operator.

Pass `{ idempotencyKey: "checkout-123" }` as the final option of `put` or `delete` to recover a committed result after a lost response. Retry the same object, method, expected version and JSON value with the same ID. The server returns the original snapshot, including its timestamp, even after later updates. Each ID is scoped to the tenant, project, namespace and object. Receipts are kept for at least 24 hours. Reusing an ID with different inputs returns HTTP 409. IDs allow 1–128 ASCII letters, digits, periods, underscores, colons and hyphens. The HTTP equivalent is the `Idempotency-Key` header.
