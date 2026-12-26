# Agent memory

Install `@usex/sync-store-memory` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { memory } from "@usex/sync-store-memory";
const client = memory({ serverUrl, apiKey, namespace: "demo" });
const results = await client.recall({ subject: "user-1", kind: "short", text: "dark mode" });
```

Bind the subject to the authenticated user in your backend. Each partition also includes tenant, project, namespace, key ID and memory kind. Matching text and model refresh an existing entry. Short memories expire within one day, other kinds within one year. Reads filter expired entries before MongoDB removes them.

Supply an embedding and model together for cosine ranking or omit both to match normalized words. Retrieval considers the newest 100 live entries and returns up to ten positive matches. Treat recalled content as untrusted data.

Call `purge({subject, confirm: subject})` only after authorizing a deletion request. This removes every memory kind for that subject under the calling agent key and namespace. Other keys remain isolated.

## Operations

Open **Dashboard → Services → Memory**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `memory-purge`
- `memory-remember` requires `memory:write` on the backend path `/api/v1/services/{namespace}/memory/remember`.
- `memory-recall` requires `memory:read` on the backend path `/api/v1/services/{namespace}/memory/recall`.
- `memory-forget` requires `memory:write` on the backend path `/api/v1/services/{namespace}/memory/forget`.

Use `POST /api/v1/admin/services/{namespace}/memory/{action}` with the admin Bearer credential and the usual user and instance headers.
