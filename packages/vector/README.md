# Vector retrieval

Install `@usex/sync-store-vector` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { vector } from "@usex/sync-store-vector";
const client = vector({ serverUrl, apiKey, namespace: "demo" });
const hits = await client.nearest({ model: "v1", tag: "docs", vector: [1, 0], text: "", limit: 5 });
```

Generate embeddings in your application and version the model identifier. Reads use the same project, key ID, namespace, model revision, dimension and tag as writes. Reindex each changed passage by ID. Tenant value encryption covers the passage and coordinates.

Pass empty text for cosine similarity alone. Hybrid ranking uses 80% cosine and 20% lexical overlap. Exact scoring is bounded to the first 512 matching IDs in order. Partition large corpora by tag. For retrieval-augmented generation, treat passages as untrusted content and include the source ID.

For a larger knowledge base, send up to 512 candidate document IDs from a trusted external index as `candidates`. Scoring still enforces the key partition, model, dimension and tag. Use the returned text and IDs as untrusted passages with source references.

## Operations

Open **Dashboard → Services → Vector**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `vector-upsert` requires `vector:write` on the backend path `/api/v1/services/{namespace}/vector/upsert`.
- `vector-nearest` requires `vector:read` on the backend path `/api/v1/services/{namespace}/vector/nearest`.

Use `POST /api/v1/admin/services/{namespace}/vector/{action}` with the admin Bearer credential and the usual user and instance headers.
