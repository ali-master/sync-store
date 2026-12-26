# Regional replicas

Install `@usex/regions` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { regions } from "@usex/regions";
const client = regions({ serverUrl, apiKey, namespace: "demo" });
const routing = await client.status();
```

Configure each deployment from version zero. Assign a unique local name, an explicit allow-list and the same primary, or null for concurrent writers. Writes target the regional record store only. Call `replicate(key, from, to)` from a trusted server worker with two independently configured clients. Compare counters to measure lag. Repeated merges are safe. The highest logical counter wins with lexical source ID as the tie-breaker.

Fence the old primary and reconcile outstanding changes before manually promoting a peer. This is asynchronous per-key replication. The allow-list constrains the export API, not what privileged callers do after receiving plaintext.

## Operations

Open **Dashboard → Services → Regions**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `regions-status`
- `regions-configure`
- `regions-write`
- `regions-pull`
- `regions-merge`

Use `POST /api/v1/admin/services/{namespace}/regions/{action}` with the admin Bearer credential and the usual user and instance headers.
