import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Play, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/motion/card";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";

type Action = {
  action: string;
  scope: string;
  read: boolean;
  description: string;
  sample: Record<string, unknown>;
};
type Service = { name: string; actions: Action[] };
function Operation({ name, action }: { name: string; action: Action }) {
  const { request } = useConsole();
  const [namespace, setNamespace] = useState("default");
  const [body, setBody] = useState(JSON.stringify(action.sample, null, 2));
  const run = useMutation({
    mutationFn: async () => {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(namespace))
        throw Error("Enter a valid namespace.");
      return request(
        "services/" + namespace + "/" + name + "/" + action.action,
        "POST",
        JSON.parse(body),
        undefined,
        undefined,
        90000,
      );
    },
  });
  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-sm">{action.description}</p>
      <code className="text-xs text-muted-foreground">
        {name === "agents" && !action.read
          ? "Dashboard review only"
          : "MCP · " + name + "-" + action.action}{" "}
        · {action.scope}
      </code>
      <Input label="Namespace" value={namespace} onChange={setNamespace} disabled={run.isPending} />
      <label className="grid gap-2 text-sm">
        Parameters
        <textarea
          className="min-h-36 rounded-xl border bg-muted/50 p-4 font-mono text-xs"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={run.isPending}
          spellCheck={false}
        />
      </label>
      <Button
        disabled={run.isPending}
        onClick={() => {
          if (
            action.read ||
            window.confirm("Apply " + name + " / " + action.action + " in " + namespace + "?")
          )
            run.mutate();
        }}
      >
        <Play size={14} />
        {run.isPending ? "Running…" : action.action}
      </Button>
      {run.error && <p role="alert">{run.error.message}</p>}
      {run.isSuccess && (
        <pre role="status" className="max-h-96 overflow-auto rounded-xl border p-4 text-xs">
          {JSON.stringify(run.data, null, 2)}
        </pre>
      )}
    </div>
  );
}
export function ServicesPage() {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const [search, filter] = useState(""),
    [selected, select] = useState(""),
    [method, choose] = useState("");
  const query = useQuery<Service[]>({
    queryKey: ["services", sessionId],
    queryFn: () => request("services"),
  });
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!query.data) return <p role="status">Loading services…</p>;
  const visible = query.data.filter((s) => s.name.includes(search.toLowerCase()));
  const service = visible.find((s) => s.name === selected) ?? visible[0];
  const action = service?.actions.find((a) => a.action === method) ?? service?.actions[0];
  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
      <Card size="compact">
        <CardContent className="grid gap-1">
          <Input
            leftIcon={<Search size={14} />}
            aria-label="Find a service"
            placeholder="Find a service"
            value={search}
            onChange={filter}
          />
          {visible.map((s) => (
            <Button
              className="justify-start capitalize"
              aria-pressed={s === service}
              key={s.name}
              variant={s === service ? "secondary" : "ghost"}
              onClick={() => {
                select(s.name);
                choose("");
              }}
            >
              {s.name.replaceAll("-", " ")}
            </Button>
          ))}
        </CardContent>
      </Card>
      {service && action ? (
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="capitalize">{service.name.replaceAll("-", " ")}</CardTitle>
          </CardHeader>
          <CardContent className="grid min-w-0 gap-4">
            <div className="flex flex-wrap gap-1">
              {service.actions.map((a) => (
                <Button
                  key={a.action}
                  size="sm"
                  variant={a === action ? "primary" : "outline"}
                  aria-pressed={a === action}
                  onClick={() => choose(a.action)}
                >
                  {a.action}
                </Button>
              ))}
            </div>
            <Operation
              key={service.name + "/" + action.action}
              name={service.name}
              action={action}
            />
          </CardContent>
        </Card>
      ) : (
        <p>No matching services.</p>
      )}
    </div>
  );
}
