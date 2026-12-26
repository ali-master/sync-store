# Incident management

Install `@usex/sync-store-incidents` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { incidents } from "@usex/sync-store-incidents";
const client = incidents({ serverUrl, apiKey });
const report = await client.budget({ hours: 24, target: 99.9 });
```

The report counts instrumented HTTP requests and errors in the project. Burn above one means failures exceeded the window budget. No traffic produces null availability. Maintenance notes do not exclude requests automatically.

Use a distinct ID per incident. Start at version zero, append timestamped notes and record the root cause before resolving. Resolved incidents cannot be reopened. Keep notes private. Expose a separately reviewed summary if you operate a public status page.

For a public status endpoint, call `status({ids})` on the server with an application-owned list of up to 20 public IDs. Return only these stage and timestamp summaries. The full timeline contains private notes. Keep the administrator credential out of public pages.

## Operations

Open **Dashboard → Services → Incidents**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `incidents-status`
- `incidents-budget`
- `incidents-timeline`
- `incidents-update`

Use `POST /api/v1/admin/services/{namespace}/incidents/{action}` with the admin Bearer credential and the usual user and instance headers.

### Public status and alerts

```ts
import { incidentAlerts, statusPage } from "@usex/sync-store-incidents";

// A server route with a fixed, reviewed list of public incident IDs.
export const GET = () => statusPage(client, ["api"]);

// After recording a transition, pass only the public fields to the notification worker.
const [row] = await client.status({ ids: ["api"] });
if (row) {
  const { slack, pagerDuty } = incidentAlerts("production", row);
  await notifications.enqueue({ slack, pagerDuty });
}
```

`statusPage` returns an HTML Response with a 30-second public cache. Use public identifiers only. The worker supplies the Slack webhook and PagerDuty Events API v2 routing key from server secrets. Deliver each transition in order, deduplicate retries, and skip null PagerDuty events during maintenance. The helper produces payloads and makes no outbound notification calls.
