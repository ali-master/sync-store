# Distributed cache

Install `@usex/sync-store-cache` and grant `cache:read` and `cache:write` for the namespace. Use a server-side key with POST permission.

```ts
import { createCache } from "@usex/sync-store-cache";
const cache = createCache({serverUrl, apiKey, namespace: "products"});
const products = await cache.getOrSet("popular", loadProducts, {ttl: 300});
await cache.invalidate("popular");
```

A miss reserves the key for 30 seconds. Keep loaders side-effect free. A loader that outlives its lease cannot overwrite another result. TTL is 1–2,592,000 seconds. Expiration is checked on reads before background deletion.

In Dashboard → Services → Cache, list the first 100 live entries or inspect, populate and invalidate one key. The matching MCP tools are `cache-list`, `cache-get`, `cache-put`, `cache-invalidate` and `cache-reserve`. All take a namespace. Server integrations can POST a JSON object to `/api/v1/services/{namespace}/cache/{action}` with the usual backend key and instance headers. Dashboard service actions use the signed-in administrator’s own tenant and project.
