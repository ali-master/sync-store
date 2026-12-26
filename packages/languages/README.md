# Cross-language bindings

Install `@usex/sync-store-languages` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { languages } from "@usex/sync-store-languages";
const client = languages({ serverUrl, apiKey, namespace: "demo" });
const { source } = await client.generate({ language: "python" });
```

Generate code at build time for Python, Go, Rust, PHP, Java, C#, Dart or Swift. The selected namespace is embedded in the methods. Save the returned source as a library file. Use `contract` to inspect method inputs and required backend permissions.

Supply a transport function which POSTs the supplied JSON to a fixed HTTPS origin and the generated path, disables redirects, enforces a timeout, rejects non-success responses and returns the payload. On a server supply a narrowly scoped API key and instance and user IDs. On mobile route through your authenticated backend and never embed service credentials. These bindings delegate transport and do not implement offline sync.

Call `routes()` for the data methods exposed to generated bindings, then use `contract({name})` for each schema. Validate transport implementations against the same namespace and server version. Admin operations are excluded.

## Operations

Open **Dashboard → Services → Languages**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `languages-routes`
- `languages-contract`
- `languages-generate`

Use `POST /api/v1/admin/services/{namespace}/languages/{action}` with the admin Bearer credential and the usual user and instance headers.
