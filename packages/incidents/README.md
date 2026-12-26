# Incident management

Install `@usex/incidents` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { incidents } from "@usex/incidents";
const client = incidents({ serverUrl, apiKey });
const report = await client.budget({ hours: 24, target: 99.9 });
```

The report counts instrumented HTTP requests and errors in the project. Burn above one means failures exceeded the window budget. No traffic produces null availability. Maintenance notes do not exclude requests automatically.

Use a distinct ID per incident. Start at version zero, append timestamped notes and record the root cause before resolving. Resolved incidents cannot be reopened. Keep notes private. Expose a separately reviewed summary if you operate a public status page.

## Operations

Open **Dashboard → Services → Incidents**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `incidents-budget`
- `incidents-timeline`
- `incidents-update`

Use `POST /api/v1/admin/services/{namespace}/incidents/{action}` with the admin Bearer credential and the usual user and instance headers.
