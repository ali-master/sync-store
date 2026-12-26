# Document collections

Install `@usex/sync-store-database` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { database } from "@usex/sync-store-database";
const client = database({ serverUrl, apiKey, namespace: "demo" });
const page = await client.list({ after: 0, tag: "stock" });
```

The server partitions each collection by project, namespace and authenticated key ID. Two keys cannot see one another's rows. Publish a namespace schema to validate documents on write. Supply version zero to create or the last observed version to replace. Values are capped at 16 KiB.

Use `database<MyDocument>(options)` for typed values and `watch(client, signal, after)` for a bounded change feed. Persist the last consumed sequence. Rapid updates to a single ID can coalesce. Tag filters and sequence order use compound indexes. Tags remain visible to the database.

Set `waitMs` from 0 to 3000 for a bounded change-stream wait on an empty page. The SDK watcher requests 1500 ms and closes its stream after each request. Use `aggregate({limit: 20})` for descending live document counts by tag. These operations only see the caller’s partition.

## Operations

Open **Dashboard → Services → Database**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `database-aggregate`
- `database-list` requires `database:read` on the backend path `/api/v1/services/{namespace}/database/list`.
- `database-count` requires `database:read` on the backend path `/api/v1/services/{namespace}/database/count`.
- `database-put` requires `database:write` on the backend path `/api/v1/services/{namespace}/database/put`.

Use `POST /api/v1/admin/services/{namespace}/database/{action}` with the admin Bearer credential and the usual user and instance headers.
