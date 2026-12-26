# Local emulator

Install `@usex/sync-store-emulator` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { emulator } from "@usex/sync-store-emulator";
const client = emulator({ serverUrl, apiKey });
const sample = await client.fixture();
```

Import `createEmulator` to run locally without credentials. Supply a synthetic snapshot to seed KV, FIFO queues and object state. Simulate failures with `offline(true)` and `failNext(count)`. Object reducers run synchronously. Serialize `snapshot()` for repeatable tests.

The optional dashboard and MCP operations return synthetic fixtures or validate submitted test data without touching application collections. Do not send production data. The local emulator omits distributed leases, TTL and network timing.

Use `restore(snapshot)` to replace in-memory fixture state during a test. It clones the supplied values. A restore does not change connectivity or pending simulated failures.

## Operations

Open **Dashboard → Services → Emulator**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `emulator-fixture`
- `emulator-validate`

Use `POST /api/v1/admin/services/{namespace}/emulator/{action}` with the admin Bearer credential and the usual user and instance headers.
