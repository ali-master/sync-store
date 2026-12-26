# Directory provisioning

Install `@usex/sync-store-identity` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { identity } from "@usex/sync-store-identity";
const client = identity({ serverUrl, apiKey });
const page = await client.list({ kind: "Users", startIndex: 1 });
```

This directory belongs to the installation. Use the bootstrap administrator or its SSO session. Set `SCIM_TOKEN` to a randomly generated secret of at least 32 characters on every replica. Provision active users before enabling it. Setting it requires an active record for every SSO login and every authenticated SSO request. Optionally require membership by setting `SSO_REQUIRED_GROUP`. Keep a separate bootstrap credential for recovery. Never send the SCIM token to the dashboard.

Configure your directory synchronizer to use `/api/v1/scim/v2` over HTTPS with the SCIM Bearer token. The supported [SCIM subset](https://www.rfc-editor.org/rfc/rfc7644.html) includes Users and Groups, pagination, exact userName or displayName filters, create, read, replace, deactivate, replace active and add/remove/replace members by ID. DELETE disables the entry. Names are immutable. Re-enable existing users with PATCH instead of creating duplicates.

For SAML deployments, connect the upstream identity provider to an [OIDC broker](https://www.keycloak.org/docs/latest/server_admin/index.html#_identity_broker) and configure dashboard SSO against that issuer. Only map verified email claims. The API does not parse SAML assertions. Keep the existing SSO allow-list in place.

Use `GET /api/v1/scim/v2/ServiceProviderConfig` to check provisioning capabilities. Supply the returned resource ETag in `If-Match` on changes. A stale validator returns 412. Group removals accept `members[value eq "id"]` in a PATCH operation.

## Operations

Open **Dashboard → Services → Identity**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `identity-list`
- `identity-sync`
- `identity-status`

Use `POST /api/v1/admin/services/{namespace}/identity/{action}` with the admin Bearer credential and the usual user and instance headers.
