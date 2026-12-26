# Recovery drills

Install `@usex/sync-store-chaos` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { chaos } from "@usex/sync-store-chaos";
const client = chaos({ serverUrl, apiKey });
const runs = await client.history();
```

Run a virtual-time simulation of socket disconnection, Redis delay, unavailable replica or lost network acknowledgement. Delays use exponential backoff starting at 250 ms, capped at 30 seconds. Compare recovery time with your retry budget.

The model assumes one idempotent command. A lost acknowledgement can cause a retry after the command already applied. No target host, shell command or live fault injection is accepted. Results model the configured assumptions and do not establish production resilience.

Inspect `verified` and `duplicateAttempts` in new drill results. A successful model run requires an acknowledgement and one distinct application. Validate deployment recovery separately with the live distributed SDK suite.

## Operations

Open **Dashboard → Services → Chaos**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `chaos-simulate`
- `chaos-history`

Use `POST /api/v1/admin/services/{namespace}/chaos/{action}` with the admin Bearer credential and the usual user and instance headers.
