# Service traces

Install `@usex/sync-store-telemetry` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { telemetry } from "@usex/sync-store-telemetry";
const client = telemetry({ serverUrl, apiKey });
const slow = await client.recent({ ms: 500 });
```

Register your OpenTelemetry provider before API startup to propagate active traces and export spans. Without a provider, the local sample has independent IDs. Service spans cover the catalog handler and exclude request payloads and authentication headers.

Set `SERVICE_TRACE_RATE` between zero and one. The local sample defaults to one percent plus errors and operations lasting at least 500 ms. At most 64 best-effort writes run concurrently per process. MongoDB expires spans after seven days. Use the trace ID to group samples. Do not compute availability from this biased sample.

Inspect `spanId` and `slow` on sampled operations. Open a trace in Services for the relative start times and durations. Clock synchronization across replicas affects visual ordering.

## Operations

Open **Dashboard → Services → Telemetry**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `telemetry-recent`
- `telemetry-trace`

Use `POST /api/v1/admin/services/{namespace}/telemetry/{action}` with the admin Bearer credential and the usual user and instance headers.
