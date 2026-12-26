# Workload identity

Install `@usex/workload-identity` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { workloadIdentity } from "@usex/workload-identity";
const client = workloadIdentity({ serverUrl, apiKey });
const mappings = await client.list();
```

Provision a dedicated scoped backend key with namespace restrictions, then bind its ID. Workload credentials only authorize backend data operations. Disabling the parent, removing the binding or changing its project prevents new requests.

Supply `WORKLOAD_ISSUER`, `WORKLOAD_AUDIENCE` and `WORKLOAD_JWKS` as a pinned public JSON Web Key Set on every replica. Roll the trusted keys alongside your issuer. For Kubernetes use a projected service account token for that audience and the exact subject `system:serviceaccount:demo:app`. Supply `workloadKey(bindingId, jwt)` to the data SDK. Refresh before five minutes from issuance. The server verifies the signature, subject, issuer, audience, issued-at and expiry.

For SPIFFE use `workloadKey(bindingId)` over directly authenticated mTLS. The API process must terminate TLS and validate the client certificate chain. The only SAN must be the configured SPIFFE URI. Proxy headers are ignored. The default HTTP listener cannot accept this mode.

## Operations

Open **Dashboard → Services → Workload Identity**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `workload-identity-list`
- `workload-identity-bind`
- `workload-identity-revoke`

Use `POST /api/v1/admin/services/{namespace}/workload-identity/{action}` with the admin Bearer credential and the usual user and instance headers.
