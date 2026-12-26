# Multilingual search

Install `@usex/sync-store-search` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { search } from "@usex/sync-store-search";
const client = search({ serverUrl, apiKey, namespace: "demo" });
const results = await client.query({ q: "كتاب" });
```

Index short searchable summaries by ID with a non-sensitive facet. Search with the same key. Arabic and Persian character variants and diacritics are normalized. The index covers the first 128 distinct words, up to 48 characters each, and 1024 unique bigrams. Exact terms outrank prefixes and approximate matches.

Use the returned normalized highlights as autocomplete suggestions. Render text safely without HTML. At most 128 candidates are scored and 20 returned. Facets summarize the scored candidates. Narrow by facet if truncated. Token frequency and facets are visible even when stored text is encrypted.

Call `stats()` for partition-local query, empty-result, truncation and returned-result totals. Counters do not store search text. The counts measure queries including retries.

## Operations

Open **Dashboard → Services → Search**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `search-stats`
- `search-index` requires `search:write` on the backend path `/api/v1/services/{namespace}/search/index`.
- `search-query` requires `search:read` on the backend path `/api/v1/services/{namespace}/search/query`.

Use `POST /api/v1/admin/services/{namespace}/search/{action}` with the admin Bearer credential and the usual user and instance headers.
