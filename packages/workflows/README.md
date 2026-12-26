# Durable workflows

Install `@usex/sync-store-workflows` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { workflows } from "@usex/sync-store-workflows";
const client = workflows({ serverUrl, apiKey, namespace: "demo" });
const run = await client.inspect({ id: "release-1" });
```

Build a sequence in the dashboard and assign a unique run ID. Your worker polls `inspect`, executes the indexed task when running and available, then submits `success` or `error` at the observed version. Use the run ID and step index as the external idempotency key. A restart can replay work before acknowledgement.

Errors back off exponentially until the step exhausts its attempts. A waiting step requires approval or rejection by another administrator outside MCP. Failed and completed runs are terminal. Start a new ID to use a changed definition.

For multiple workers use `claim` with the observed version, a unique worker ID and a lease of 1–900 seconds. Pass the returned version and same worker to `advance`. Reclaim expired steps by reading the current revision. Use the run ID and step index as an idempotency key for external effects.

## Operations

Open **Dashboard → Services → Workflows**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `workflows-claim`
- `workflows-inspect`
- `workflows-start`
- `workflows-advance`

Use `POST /api/v1/admin/services/{namespace}/workflows/{action}` with the admin Bearer credential and the usual user and instance headers.
