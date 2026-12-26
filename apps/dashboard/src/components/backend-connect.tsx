import { PackageDirectory } from "./service-directory";
import { useState } from "react";
import { name as kvPackage } from "../../../../packages/kv/package.json";
import { name as objectsPackage } from "../../../../packages/durable-objects/package.json";
import { name as queuesPackage } from "../../../../packages/queues/package.json";
import { name as cachePackage } from "../../../../packages/cache/package.json";
import { name as locksPackage } from "../../../../packages/locks/package.json";
import { name as pubsubPackage } from "../../../../packages/pubsub/package.json";
import { name as presencePackage } from "../../../../packages/presence/package.json";
import { name as webhooksPackage } from "../../../../packages/webhooks/package.json";
import { name as schedulerPackage } from "../../../../packages/scheduler/package.json";
import { name as flagsPackage } from "../../../../packages/flags/package.json";
import { name as ratelimiterPackage } from "../../../../packages/rate-limiter/package.json";
import { name as schemaPackage } from "../../../../packages/schema/package.json";
import { name as storagePackage } from "../../../../packages/storage/package.json";
import { CodeBlock } from "./agents/code-block";
import { Card, CardHeader, CardTitle, CardDescription } from "./motion/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./motion/tabs";

const guides = [
  {
    title: "KV",
    name: kvPackage,
    symbol: "createKV",
    scopes: "kv:read and kv:write",
    example: `const catalog = createKV({ ...connection, namespace: "catalog" });
await catalog.put("product/42", { stock: 7 }, { ttlSeconds: 300 });
const product = await catalog.get<{ stock: number }>("product/42");
console.log(product?.value.stock);`,
  },
  {
    title: "Durable Objects",
    name: objectsPackage,
    symbol: "DurableObjects",
    scopes: "durable-objects:read and durable-objects:write",
    example: `const objects = new DurableObjects(connection);
const counters = objects.namespace<{ count: number }>("counters");
const updated = await counters.transaction("page-views", (current) => ({
  value: { count: (current.value?.count ?? 0) + 1 },
}));
console.log(updated.value?.count);`,
  },
  {
    title: "Queues",
    name: queuesPackage,
    symbol: "Queue",
    scopes: "queue:send",
    example: `const reports = new Queue<{ reportId: string }>({
  ...connection,
  name: "reports",
});
const job = await reports.send({ reportId: "weekly" });
console.log(job.id);`,
  },
  {
    title: "Cache",
    name: cachePackage,
    symbol: "createCache",
    scopes: "cache:read and cache:write",
    example: `const cache = createCache({ ...connection, namespace: "products" });
await cache.put("popular", ["product/42"], 300);
console.log(await cache.get("popular"));`,
  },
  {
    title: "Locks",
    name: locksPackage,
    symbol: "createLock",
    scopes: "locks:write",
    example: `const locks = createLock({ ...connection, namespace: "invoices" });
await locks.runExclusive("invoice-42", async ({ fence }) => {
  // Pass the fence to the protected writer to reject stale holders.
  console.log(fence);
});`,
  },
  {
    title: "Pub/Sub",
    name: pubsubPackage,
    symbol: "PubSub",
    scopes: "pubsub:read and pubsub:write",
    example: `const bus = new PubSub<{ id: number }>(connection);
const event = await bus.publish("orders", { id: 42 });
console.log(await bus.read("orders", event.seq - 1));`,
  },
  {
    title: "Presence",
    name: presencePackage,
    symbol: "Presence",
    scopes: "presence:read and presence:write",
    example: `const rooms = new Presence(connection);
await rooms.heartbeat("design", { state: "editing" });
console.log(await rooms.list("design"));
await rooms.leave("design");`,
  },
  {
    title: "Webhooks",
    name: webhooksPackage,
    symbol: "webhooks",
    scopes: "webhooks:read",
    example: `const hooks = webhooks({ ...connection, namespace: "orders" });
console.log(await hooks.history());`,
  },
  {
    title: "Scheduler",
    name: schedulerPackage,
    symbol: "scheduler",
    scopes: "scheduler:write and scheduler:read",
    example: `const tasks = scheduler({ ...connection, namespace: "reports" });
await tasks.save("morning", "0 9 * * *", "Asia/Tehran");
console.log(await tasks.list());`,
  },
  {
    title: "Flags",
    name: flagsPackage,
    symbol: "featureFlags",
    scopes: "flags:read for evaluation, flags:write for history",
    example: `const flags = featureFlags({ ...connection, namespace: "features" });
console.log(await flags.enabled("new-search", "user-42"));

// Management key only. Inspect the published revision without changing it.
const main = await flags.checkout("main");
console.log(main.version, await flags.audit(main.version));`,
  },
  {
    title: "Rate limits",
    name: ratelimiterPackage,
    symbol: "rateLimiter",
    scopes: "rate-limiter:write",
    example: `const limit = rateLimiter({ ...connection, namespace: "billing" });
const budget = await limit.consume("customer-42", 10, 60);
if (!budget.allowed) throw new Error("Too many requests");`,
  },
  {
    title: "Schemas",
    name: schemaPackage,
    symbol: "schemaRegistry",
    scopes: "schema:read",
    example: `const registry = schemaRegistry({ ...connection, namespace: "catalog" });
console.log(await registry.validate({ stock: 7 }));`,
  },
  {
    title: "Files",
    name: storagePackage,
    symbol: "objectStorage",
    scopes: "storage:read",
    example: `const files = objectStorage({ ...connection, namespace: "reports" });
console.log((await files.list()).items);`,
  },
];

export function BackendConnect({ serverUrl }: { serverUrl: string }) {
  const [selected, select] = useState(guides[0].name);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Connect your backend</CardTitle>
          <CardDescription>
            Run these TypeScript examples in Node.js or Bun. Set SYNC_STORE_API_KEY in your server
            environment to a server key with access to the example namespace. Allow POST for service
            calls. Keep the key out of client code.
          </CardDescription>
        </CardHeader>
        <Tabs value={selected} onValueChange={select} variant="segment" className="min-w-0 px-4">
          <TabsList aria-label="Backend package" wrapperClassName="max-w-full">
            {guides.map((g) => (
              <TabsTrigger key={g.name} value={g.name}>
                {g.title}
              </TabsTrigger>
            ))}
          </TabsList>
          {guides.map((g) => (
            <TabsContent key={g.name} value={g.name} className="min-w-0 space-y-3">
              <p className="text-sm text-muted-foreground">
                Required scopes: <code>{g.scopes}</code>
              </p>
              <CodeBlock
                filename="Install"
                language="bash"
                code={`npm install ${g.name}`}
                showLineNumbers={false}
              />
              <CodeBlock
                filename="server.ts"
                code={`import { ${g.symbol} } from "${g.name}";

const connection = {
  serverUrl: ${JSON.stringify(serverUrl)},
  apiKey: process.env.SYNC_STORE_API_KEY!,
};

${g.example}`}
              />
            </TabsContent>
          ))}
        </Tabs>
      </Card>
      <PackageDirectory serverUrl={serverUrl} />
    </>
  );
}
