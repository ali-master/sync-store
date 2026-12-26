# Project capacity

Use `@usex/sync-store-capacity` on a trusted backend with `admin:read`. In the dashboard open Services → Capacity, or call `capacity-report` through MCP with the same project and scope.

```ts
import { capacity } from "@usex/sync-store-capacity";
const report = await capacity({serverUrl,apiKey}).report({hours:24,threshold:10000});
console.log(report.peak, report.hoursAtCapacity);
```

Choose 1–168 completed UTC hours and a positive hourly request threshold. Each recorded hour includes HTTP requests, HTTP errors, quota rejections and a flag for traffic at or above the threshold. Peak counts requests in the busiest hour. The report excludes the current partial hour and aggregates across keys and replicas within the project. Missing hours have no recorded telemetry. The threshold is advisory and does not change quota enforcement.
