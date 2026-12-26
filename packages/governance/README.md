# Data governance

Install `@usex/sync-store-governance` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { governance } from "@usex/sync-store-governance";
const client = governance({ serverUrl, apiKey, namespace: "demo" });
const record = await client.inspect({ keyId: "key-id", id: "record" });
```

Select a document by collection, owning key ID and document ID. Inspection masks values and flags potential personal fields by top-level names and email-like strings. Treat these signals as hints for manual classification.

Use the current version to set a hold or retention window. A hold prevents replacement, archival and erasure. Each replica checks up to 200 due documents each minute. Archiving hides rows from document lists without moving the underlying bytes. Only an explicit erase with the archived revision permanently removes a row. Existing backups require separate retention policies.

Use `inventory({keyId, after: 0})` for a page of up to 100 revision and hold records. Continue with `next`. The inventory excludes document bodies. Verify subject ownership in your application before exporting data or erasing an archived revision.

## Operations

Open **Dashboard → Services → Governance**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `governance-inventory`
- `governance-inspect`
- `governance-classify`
- `governance-erase`

Use `POST /api/v1/admin/services/{namespace}/governance/{action}` with the admin Bearer credential and the usual user and instance headers.
