# Edge delivery

Install `@usex/sync-store-edge` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { edge } from "@usex/sync-store-edge";
const client = edge({ serverUrl, apiKey, namespace: "demo" });
const policy = await client.policy();
```

Publish only public KV values. Use a separate worker key with the `edge:read` scope restricted to the selected namespace. Enable Node compatibility for the server SDK. Wrap the scoped reader as `cachedReader(edge(options), env.CACHE, partition)` using a Workers KV binding. Partition by tenant, project, namespace and rollout revision. Pass the execution context when reading to refresh stale data in the background.

Fresh and stale windows are in seconds. Republish an empty key list and change the partition to invalidate cached entries immediately. Never use a shared edge cache for sensitive data.

Wrap a cached reader with `edgeHandler(read, authorize)` in a Worker. Pass the incoming request and execution context to the handler. It accepts a GET with one key path segment and runs authorization before any cache access. Scope the cache partition to the deployment, project, namespace and policy revision.

## Operations

Open **Dashboard → Services → Edge**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `edge-policy`
- `edge-publish`
- `edge-fetch` requires `edge:read` on the backend path `/api/v1/services/{namespace}/edge/fetch`.

Use `POST /api/v1/admin/services/{namespace}/edge/{action}` with the admin Bearer credential and the usual user and instance headers.
