# Distributed locks

Install `@usex/locks`. Grant `locks:read` for inspection and `locks:write` for leases, with POST access.

```ts
import {createLock} from "@usex/locks";
const locks=createLock({serverUrl,apiKey,namespace:"billing"});
await locks.runExclusive("invoice-42", async ({fence}) => saveInvoiceIfNewer(42,fence));
```

The protected resource must atomically reject older fencing numbers. Counters survive release. Use bounded lock names. The default 30-second lease expires independently of your callback. Renew long jobs explicitly and stop on loss. A busy lock rejects immediately.

Dashboard → Services → Locks and MCP expose `locks-inspect`, `locks-acquire`, `locks-renew` and `locks-release`. Supply a namespace, key and 1–300 seconds for acquisition. Copy the returned lease privately for renewal or release.
