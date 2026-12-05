import { useState } from "react";
import { name as kvPackage } from "../../../../packages/kv/package.json";
import { name as objectsPackage } from "../../../../packages/durable-objects/package.json";
import { name as queuesPackage } from "../../../../packages/queues/package.json";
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
];

export function BackendConnect({ serverUrl }: { serverUrl: string }) {
  const [selected, select] = useState(guides[0].name);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Connect your backend</CardTitle>
        <CardDescription>
          Run these TypeScript examples in Node.js or Bun. Set SYNC_STORE_API_KEY in your server
          environment to an application key with access to the example namespace.
        </CardDescription>
      </CardHeader>
      <Tabs value={selected} onValueChange={select} variant="segment" className="min-w-0 px-4">
        <TabsList aria-label="Backend package" wrapperClassName="w-fit">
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
  );
}
