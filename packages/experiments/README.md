# Controlled experiments

Install `@usex/sync-store-experiments` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { experiments } from "@usex/sync-store-experiments";
const client = experiments({ serverUrl, apiKey, namespace: "demo" });
const report = await client.report({ name: "checkout" });
```

Launch two to eight unique variants with control first. The rollout percentage determines enrollment, then enrolled subjects split across all variants including control. Derive segment and stable subject IDs on your backend. The assignment is deterministic and repeat calls do not increase exposures.

Record one terminal outcome for each enrolled subject. When a non-control variant reaches the exposure floor and its failure count divided by exposures exceeds the threshold, new assignments return control. Stop manually if needed. A new experiment requires a new name.

After a manual stop, `report` compares conversion rates to control with a two-sided pooled proportion test and Bonferroni correction across variants. Small samples return null. Use only for a preplanned fixed horizon with mature outcomes. Early safety stops and repeated inspection invalidate a fixed-horizon significance claim.

## Operations

Open **Dashboard → Services → Experiments**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `experiments-launch`
- `experiments-assign` requires `experiments:write` on the backend path `/api/v1/services/{namespace}/experiments/assign`.
- `experiments-record` requires `experiments:write` on the backend path `/api/v1/services/{namespace}/experiments/record`.
- `experiments-report`
- `experiments-stop`

Use `POST /api/v1/admin/services/{namespace}/experiments/{action}` with the admin Bearer credential and the usual user and instance headers.

Safety stops set `stopReason` to `safety` and suppress significance comparisons permanently. Calling `stop` again preserves the original reason. A manual stop is appropriate for analysis only at the preplanned horizon.
