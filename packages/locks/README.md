# Distributed locks

Install `@usex/sync-store-locks`. Grant `locks:read` for inspection and `locks:write` for leases, with POST access.

```ts
import {createLock} from "@usex/sync-store-locks";
const locks=createLock({serverUrl,apiKey,namespace:"reports"});
await locks.runExclusive("report-42", async ({fence}) => saveReportIfNewer(42,fence));
```

The protected resource must atomically reject older fencing numbers. Counters survive release. Use bounded lock names. The default 30-second lease expires independently of your callback. Renew long jobs explicitly and stop on loss. A busy lock rejects immediately.

Dashboard → Services → Locks and MCP expose `locks-inspect`, `locks-acquire`, `locks-renew` and `locks-release`. Supply a namespace, key and 1–300 seconds for acquisition. Copy the returned lease privately for renewal or release.
