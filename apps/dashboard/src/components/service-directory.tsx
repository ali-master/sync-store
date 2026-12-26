import { useState } from "react";
import { Activity, Boxes, Braces, Database, ShieldCheck, Workflow, Package } from "lucide-react";
import { motion } from "motion/react";
import { groups, groupFor, matchesService } from "@/lib/service-groups";
import { Button } from "./motion/button/base";
import { Card, CardContent, CardHeader, CardTitle } from "./motion/card";
import { Input } from "./motion/input";
import { CodeBlock } from "./agents/code-block";

const icons = [ShieldCheck, Workflow, Database, Activity, Braces, Boxes];
const manifests = import.meta.glob<string>("../../../../packages/*/package.json", {
  import: "name",
  eager: true,
});
function packageName(name: string) {
  return manifests["../../../../packages/" + name + "/package.json"];
}
const readmes = import.meta.glob<string>("../../../../packages/*/README.md", {
  query: "?raw",
  import: "default",
});
export function ServiceHeading({ name, count }: { name: string; count: number }) {
  const group = groupFor(name);
  if (!group) return null;
  const Icon = icons[groups.indexOf(group)];
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-2 font-medium text-foreground">
        <Icon size={16} aria-hidden />
        {group.title}
      </span>
      <span>{count} operations</span>
      <code className="ml-auto rounded-lg border px-2 py-1">{packageName(name)}</code>
    </div>
  );
}

export function PackageDirectory({ serverUrl }: { serverUrl: string }) {
  const [query, filter] = useState("");
  const [selected, select] = useState("permissions");
  const [code, setCode] = useState<{ name: string; source: string }>();
  const visible = groups.flatMap((g) => g.services).filter((n) => matchesService(n, query));
  const names = visible.includes(selected) ? selected : visible[0];
  async function choose(name: string) {
    select(name);
    const load = readmes["../../../../packages/" + name + "/README.md"];
    try {
      const source = (await load())?.split("```ts\n")[1]?.split("```")[0]?.trim();
      setCode({ name, source: source ?? "" });
    } catch {
      setCode({ name, source: "" });
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Enterprise packages</CardTitle>
        <p className="text-sm text-muted-foreground">
          Run the install command inside an app in this Bun workspace. Use a scoped key for data and
          a separate administrator credential for management.
        </p>
      </CardHeader>
      <CardContent className="grid gap-5 lg:grid-cols-[minmax(14rem,1fr)_2fr]">
        <div className="grid content-start gap-2">
          <Input
            aria-label="Find a package"
            placeholder="Find a package…"
            value={query}
            onChange={filter}
          />
          <div className="grid max-h-80 gap-1 overflow-y-auto">
            {groups.map((g) => {
              const entries = g.services.filter((n) => visible.includes(n));
              return (
                !!entries.length && (
                  <section key={g.title} className="grid gap-1">
                    <h3 className="px-2 pt-3 text-xs font-medium text-muted-foreground">
                      {g.title}
                    </h3>
                    {entries.map((name) => (
                      <Button
                        key={name}
                        variant={names === name ? "secondary" : "ghost"}
                        className="justify-start"
                        size="sm"
                        aria-pressed={names === name}
                        onClick={() => void choose(name)}
                      >
                        {packageName(name)}
                      </Button>
                    ))}
                  </section>
                )
              );
            })}
          </div>
        </div>
        {names ? (
          <motion.div
            key={names}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            className="grid min-w-0 content-start gap-3"
          >
            <span className="flex items-center gap-2 font-mono text-sm">
              <Package size={16} />
              {packageName(names)}
            </span>
            <CodeBlock
              filename="Workspace install"
              language="bash"
              showLineNumbers={false}
              code={"bun add '" + packageName(names) + "@workspace:*'"}
            />
            {code?.name === names && code.source ? (
              <CodeBlock
                filename="server.ts"
                code={code.source.replace(
                  "{ serverUrl, apiKey",
                  "{ serverUrl: " +
                    JSON.stringify(serverUrl) +
                    ", apiKey: process.env.SYNC_STORE_API_KEY!",
                )}
              />
            ) : (
              <Button variant="outline" onClick={() => void choose(names)}>
                Load usage example
              </Button>
            )}
          </motion.div>
        ) : (
          <p role="status">No matching packages.</p>
        )}
      </CardContent>
    </Card>
  );
}
