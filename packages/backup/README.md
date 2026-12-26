# Incremental backups

Install `@usex/backup` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { backup } from "@usex/backup";
const client = backup({ serverUrl, apiKey });
const points = await client.history();
```

Set a protected `PROJECT_BACKUP_SECRET` on every replica. Capture reads a consistent project snapshot and reuses unchanged encrypted sections across snapshots. Each capture verifies the resulting sections. The existing limit is 4096 records or 8 MiB. Sections cover Sync, branches, KV and Durable Objects only.

Schedule captures externally. Verify a point and compare its age with the recovery objective. With tenant-wide access on the default project, stage a subset and use Recovery to inspect and restore into a new project. Measure restore duration separately. Backups share the deployment database. Maintain an independent off-site copy and protect the archive and tenant decryption keys.

## Operations

Open **Dashboard → Services → Backup**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `backup-history`
- `backup-capture`
- `backup-verify`
- `backup-stage`

Use `POST /api/v1/admin/services/{namespace}/backup/{action}` with the admin Bearer credential and the usual user and instance headers.
