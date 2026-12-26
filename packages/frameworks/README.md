# Framework integrations

Install `@usex/frameworks` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { frameworks } from "@usex/frameworks";
const client = frameworks({ serverUrl, apiKey });
const setup = await client.setup({ framework: "vue" });
```

Use `@usex/nestjs`, `@usex/nextjs`, `@usex/fastify` or `@usex/hono` in trusted routes. Construct a handler with a server client and a function that resolves the current authenticated application user. Never accept identity from a request parameter. Apply application authorization, origin checks and rate limits before delegation.

Use `@usex/vue`, `@usex/nuxt`, `@usex/svelte`, `@usex/angular` or `@usex/react-native` to observe an existing client store. Connect using a session callback to your own endpoint with caching disabled. Dispose subscriptions on unmount. The adapter does not take ownership of the store.

Backend handlers fail closed for unauthenticated callers. Use one subscription per mounted store. Dispose listeners on teardown. Check the application adapter against the framework version used in your deployment.

## Operations

Open **Dashboard → Services → Frameworks**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `frameworks-setup`

Use `POST /api/v1/admin/services/{namespace}/frameworks/{action}` with the admin Bearer credential and the usual user and instance headers.
