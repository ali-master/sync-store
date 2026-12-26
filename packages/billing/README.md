# Usage plans

Install `@usex/billing` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { billing } from "@usex/billing";
const client = billing({ serverUrl, apiKey });
const estimate = await client.estimate({ month: new Date().toISOString().slice(0, 7) });
```

Assign a plan once per UTC month. All prices are USD cents. The estimate adds a per-thousand price for each started block above included requests, capped at the ceiling. The ceiling limits the estimate, not traffic. Use project rate limits for traffic control.

Telemetry is best-effort and subject to retention. Missing events can undercount usage. Reconcile against an authoritative meter before invoicing. The SDK helper `invoiceItem` prepares draft parameters for a closed month. No Stripe requests or charges are made.

## Operations

Open **Dashboard → Services → Billing**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `billing-subscribe`
- `billing-estimate`

Use `POST /api/v1/admin/services/{namespace}/billing/{action}` with the admin Bearer credential and the usual user and instance headers.
