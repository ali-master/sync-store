# Service resilience

Install `@usex/sync-store-resilience` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { resilience } from "@usex/sync-store-resilience";
const client = resilience({ serverUrl, apiKey });
const circuits = await client.status();
```

Configure `SERVICE_CONCURRENCY` per project and data operation on each API replica. Nest Shield controls admission and queues. Under high heap usage or CPU load the concurrency target halves. Excess work receives a service unavailable response. Five consecutive server errors open a local circuit for 15 seconds. Client validation errors do not trip it.

Use status to inspect the serving replica. Reset only after confirming the downstream has recovered. Admin operations remain available for recovery. Existing distributed quotas remain independent of this in-memory control.

The replica samples heap and CPU pressure at most four times per second. Status reports successful latency and a suggested timeout based on a moving average, clamped to 500–30000 ms. Apply a deadline only where the underlying operation supports cancellation.

## Operations

Open **Dashboard → Services → Resilience**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `resilience-status`
- `resilience-reset`

Use `POST /api/v1/admin/services/{namespace}/resilience/{action}` with the admin Bearer credential and the usual user and instance headers.
