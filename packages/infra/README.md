# Infrastructure manifests

Install `@usex/infra` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { infra } from "@usex/infra";
const client = infra({ serverUrl, apiKey });
const state = await client.plan({ policy: { roles: [], bindings: [] } });
```

Parse trusted YAML in your deployment job with `manifest(source)`. Plan validates the complete permission manifest and returns changed sections plus a digest bound to the project, desired content and current version. An empty role and binding set clears all policy restrictions. Review the diff before applying.

Submit the same manifest and reviewed digest. Changed versions require a new plan. CI can run `plan` periodically for drift detection. Terraform and Pulumi integrations can invoke the same API through an external runner. Only project permission resources are managed here.

## Operations

Open **Dashboard → Services → Infra**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `infra-plan`
- `infra-apply`

Use `POST /api/v1/admin/services/{namespace}/infra/{action}` with the admin Bearer credential and the usual user and instance headers.
