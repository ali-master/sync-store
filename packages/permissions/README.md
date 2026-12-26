# Project access policies

Install `@usex/sync-store-permissions` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { permissions } from "@usex/sync-store-permissions";
const client = permissions({ serverUrl, apiKey });
const { policy, version } = await client.show();
const preview = await client.simulate({
  policy,
  facts: { principal: "key-id", scope: "kv:read", hour: 12, targetNamespace: "demo" },
});
```

Use a key ID or `sso:` followed by the lowercase SHA-256 digest of the normalized SSO email as the principal. A binding restricts that identity to matching allows. An empty role list blocks it. Unbound identities keep their original grants. A matching deny wins over inherited allows. A simulation evaluates the draft alone. Existing scopes and tenant restrictions still apply.

Rules accept `scope` (including `sync:read`, `sync:write`, `admin` and `*`), `targetNamespace`, a literal single-key `prefix`, UTC `hours`, `cidr`, `country` and an authorized client TLS certificate SHA-256 `device` fingerprint. Configure `POLICY_NETWORKS` as a JSON array such as `[{"cidr":"10.0.0.0/8","country":"DE"}]`. First matching network wins. No country or device headers are trusted. A prefix cannot authorize a list or batch.

Save the complete policy with its current `version`. On conflict reload, review and simulate again. Keep a separate unbound administrator for recovery. Treat administrator scope as full control.

From a tenant administrator in the default project, pass `organization: true` to `show` or `save` to manage tenant restrictions. Each request must pass both the tenant and project policies. They have separate revision counters. Test a new policy with a non-administrator key before broad rollout.

## Operations

Open **Dashboard → Services → Permissions**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `permissions-show`
- `permissions-simulate`
- `permissions-save`

Use `POST /api/v1/admin/services/{namespace}/permissions/{action}` with the admin Bearer credential and the usual user and instance headers.
