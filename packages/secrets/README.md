# Encrypted secrets

Install `@usex/sync-store-secrets` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { secretAdmin } from "@usex/sync-store-secrets";
const client = secretAdmin({ serverUrl, apiKey, namespace: "demo" });
const versions = await client.history({ name: "signing" });
```

Enable tenant value encryption first. Each environment is a separate namespace. Use `rotate` with version zero to generate a secret, then pass the current version to replace it. Expired values are replaced with a random value on the next lease. This does not update external systems. **Do not import third-party credentials that require a coordinated rotation without an external rotation job.**

Use `secrets` with a separate server key explicitly granted `secrets:read` for lease and redemption, or `secrets:write` for import. Restrict its namespace grants to the environment. Only these backend endpoints can transfer secret values. Never log the responses. Redeem within 60 seconds with the same API key. Rotation invalidates outstanding leases.

```ts
import { secrets } from "@usex/sync-store-secrets";
const vault = secrets({ serverUrl, apiKey: backendKey, namespace: "demo" });
const { token } = await vault.lease("signing");
const { value } = await vault.redeem("signing", token);
```

Signed audit events include secret leases, redemptions and administration when signing is configured. The access table contains successful redemptions. Tokens and values stay out of service audit records.

## Operations

Open **Dashboard → Services → Secrets**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `secrets-history`
- `secrets-accesses`
- `secrets-rotate`

Use `POST /api/v1/admin/services/{namespace}/secrets/{action}` with the admin Bearer credential and the usual user and instance headers.
