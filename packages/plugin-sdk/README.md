# Signed plugin widgets

Install `@usex/sync-store-plugin-sdk` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { pluginSdk } from "@usex/sync-store-plugin-sdk";
const client = pluginSdk({ serverUrl, apiKey, namespace: "demo" });
const versions = await client.list();
```

Install an Ed25519 public key in `PLUGIN_PUBLIC_KEY`. Sign offline using `signWidget(widget, privateKey)`. Register the result with a unique name and version. Keep the signing key outside the API. Only authorized operators may register plugins. Grant `plugin-sdk:read` to runtime callers.

The runtime generates a WebAssembly function for up to 16 arithmetic instructions. Operands range from 0 to 63. Computation uses signed 32-bit wrapping arithmetic. No custom binary, external call, file, network, loop or memory access is accepted. A changed signing key invalidates old signatures.

Use `revoke` to permanently disable a signed version. The registry retains the record and rejects further execution. Deploy a new signed version to replace it.

## Operations

Open **Dashboard → Services → Plugin Sdk**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `plugin-sdk-revoke`
- `plugin-sdk-list`
- `plugin-sdk-register`
- `plugin-sdk-run` requires `plugin-sdk:read` on the backend path `/api/v1/services/{namespace}/plugin-sdk/run`.

Use `POST /api/v1/admin/services/{namespace}/plugin-sdk/{action}` with the admin Bearer credential and the usual user and instance headers.
