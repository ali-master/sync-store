# Workload identity

Install `@usex/sync-store-workload-identity` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { workloadIdentity } from "@usex/sync-store-workload-identity";
const client = workloadIdentity({ serverUrl, apiKey });
const mappings = await client.list();
```

Provision a dedicated scoped backend key with namespace restrictions, then bind its ID. Workload credentials only authorize backend data operations. Disabling the parent, removing the binding or changing its project prevents new requests.

Supply `WORKLOAD_ISSUER`, `WORKLOAD_AUDIENCE` and `WORKLOAD_JWKS` as a pinned public JSON Web Key Set on every replica. Roll the trusted keys alongside your issuer. For Kubernetes use a projected service account token for that audience and the exact subject `system:serviceaccount:demo:app`. Supply `workloadKey(bindingId, jwt)` to the data SDK. Refresh before five minutes from issuance. The server verifies the signature, subject, issuer, audience, issued-at and expiry.

For SPIFFE use `workloadKey(bindingId)` over directly authenticated mTLS. Set `SYNC_TLS_CERT`, `SYNC_TLS_KEY` and `SYNC_CLIENT_CA` to the server chain, server private key and client trust bundle file paths. This makes the whole listener require client certificates over TLS 1.3. Use a dedicated API replica for workloads. Clients must present a certificate issued by the configured CA. The only SAN must be the configured SPIFFE URI. Proxy headers are ignored. The default HTTP listener cannot accept this mode.

For issuer key rotation set `WORKLOAD_JWKS_URL` to the trusted HTTPS key set instead of `WORKLOAD_JWKS`. The verifier caches the set for five minutes and limits unknown-key refreshes to once every 30 seconds. Set the issuer and audience explicitly. Kubernetes projected tokens need a matching audience and a subject such as `system:serviceaccount:demo:app`.

## Operations

Open **Dashboard → Services → Workload Identity**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `workload-identity-list`
- `workload-identity-bind`
- `workload-identity-revoke`

Use `POST /api/v1/admin/services/{namespace}/workload-identity/{action}` with the admin Bearer credential and the usual user and instance headers.

### Dedicated listener

Use Bun 1.5 or newer for this replica. For the API Dockerfile pass `--build-arg BUN_VERSION=1.5.0`. Bun 1.4.5 lacks the peer certificate on the HTTP socket. The listener refuses to start on that version when mTLS is configured.

With Bun, pass `mutualTls: { cert, key, ca }` as PEM strings in the data SDK options. Use the HTTPS URL of the dedicated listener. Direct mTLS and pinned OHTTP are separate transport modes. Keep both the client certificate key and the CA configuration on the trusted server.
