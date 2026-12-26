# Atomic transactions

Install `@usex/sync-store-transactions` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { transactions } from "@usex/sync-store-transactions";
const client = transactions({ serverUrl, apiKey, namespace: "demo" });
const receipt = await client.status({ id: "checkout-1" });
```

Use a MongoDB replica set. Up to 16 KV puts, a durable queue job, a channel event and the receipt share one database transaction. Queue, channel and KV namespace names are identical. Use a unique business ID. After a timeout, retry with the exact same payload and property order. A conflicting payload returns a conflict.

Use the queue job as the outbox for external effects. Consumers must deduplicate by job ID. External services do not participate in this database commit. Use a follow-up transaction with its own ID for compensation.

To compensate a committed step, submit a new business ID with `compensates` set to the original ID. Supply the replacement values, message and event. Only one compensation can claim a receipt. Retry that same ID after a timeout. External effects need idempotent handlers.

## Operations

Open **Dashboard → Services → Transactions**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `transactions-status`
- `transactions-commit`

Use `POST /api/v1/admin/services/{namespace}/transactions/{action}` with the admin Bearer credential and the usual user and instance headers.
