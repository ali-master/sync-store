# Signed audit ledger

Install `@usex/sync-store-audit` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { audit } from "@usex/sync-store-audit";
const client = audit({ serverUrl, apiKey });
const page = await client.verify({ after: 0 });
const events = page.entries.map((row) => JSON.parse(row.event));
```

Set `AUDIT_SIGNING_KEY` to a protected Ed25519 PEM private key shared across API replicas. Without it, signing is disabled. Start at zero, persist the digest outside the API and pass `next` as `after` until `more` is false. Forward verified event JSON to your SIEM. Keep the verification key for archived data. Live verification uses the current key only.

Service catalog mutations record start and outcome, the authenticated actor, SSO operator hash when present, channel and correlation ID. Inputs and outputs are omitted. An interrupted operation can leave a start without a terminal event. Check application state before retrying. This log does not include unrelated HTTP endpoints or denied authentication attempts.

Set `AUDIT_ARCHIVE_BUCKET` to a dedicated bucket with Object Lock and default retention already enabled. Each export writes a verified segment under an owner-specific path and refuses to overwrite an existing object. Independently validate the bucket retention policy and archive regularly to detect truncation.

Set `AUDIT_RETENTION_DAYS` explicitly between 1 and 3650 before exporting. This requests COMPLIANCE retention for that duration. Test with disposable storage first. Configure `AUDIT_ARCHIVE_ENDPOINT` for an S3-compatible service. Pass a durable checkpoint to `forwardAudit(client, checkpoint, deliver)` and persist the new checkpoint after delivery. Use the event digest to deduplicate SIEM retries.

## Operations

Open **Dashboard → Services → Audit**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `audit-verify`
- `audit-archive`

Use `POST /api/v1/admin/services/{namespace}/audit/{action}` with the admin Bearer credential and the usual user and instance headers.
