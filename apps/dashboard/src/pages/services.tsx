import { FlagVersions } from "@/components/flag-versions";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
type Params = Record<string, unknown>;
type Draft = { action: string; params: Params };
const hints: Record<string, string> = {
  experiments: "Experiment workspace",
  "plugin-sdk": "Plugin registry",
  memory: "Agent workspace",
  languages: "Client namespace",
  governance: "Document collection",
  vector: "Vector index",
  search: "Search index",
  database: "Collection",
  cdc: "KV namespace",
  workflows: "Workflow namespace",
  transactions: "Transaction namespace",
  edge: "KV namespace",
  regions: "Replica set",
  secrets: "Environment",
  pubsub: "Channel",
  presence: "Room",
  scheduler: "Queue",
  "dead-letters": "Queue",
  webhooks: "Destination name",
  recovery: "Source project ID",
};
const projectWide = new Set([
  "billing",
  "mcp-gateway",
  "frameworks",
  "emulator",
  "infra",
  "cli",
  "backup",
  "chaos",
  "incidents",
  "resilience",
  "telemetry",
  "version-control",
  "audit",
  "workload-identity",
  "identity",
  "permissions",
  "agents",
  "alerts",
  "tabs",
  "rate-limiter",
]);
function label(name: string) {
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ");
}

function Results({
  name,
  action,
  result,
  next,
}: {
  name: string;
  action: string;
  result: unknown;
  next: (draft: Draft) => void;
}) {
  const summary = result as { items?: unknown; sample?: Record<string, number>; id?: string };
  const rows = Array.isArray(result)
    ? result
    : Array.isArray(summary?.items)
      ? summary.items
      : undefined;
  const columns = rows ? [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))] : [];
  function actions(row: Params): Draft[] {
    const id = row.id ?? row._id;
    switch (name + "/" + action) {
      case "agents/pending":
        return [{ action: "review", params: { id } }];
      case "dead-letters/list":
        return ["redrive", "discard"].map((action) => ({ action, params: { id } }));
      case "webhooks/history":
        return row.state === "failed" ? [{ action: "retry", params: { id } }] : [];
      case "cache/list":
        return [{ action: "get", params: { key: row.key } }];
      case "scheduler/list":
      case "flags/list":
        return [{ action: "remove", params: { name: row.name } }];
      case "storage/list":
        return [{ action: "download", params: { name: row.name } }];
      default:
        return [];
    }
  }
  return (
    <div className="grid min-w-0 gap-3">
      {name === "alerts" && action === "status" && summary.sample && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {Object.entries(summary.sample).map(([field, value]) => (
            <Card size="compact" key={field}>
              <CardContent>
                <span className="text-xs capitalize text-muted-foreground">{label(field)}</span>
                <p className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {name === "recovery" && action === "preview" && summary.id && (
        <div className="flex flex-wrap gap-2">
          {["inspect", "restore"].map((action) => (
            <Button key={action} onClick={() => next({ action, params: { id: summary.id } })}>
              {action} snapshot
            </Button>
          ))}
        </div>
      )}
      {rows && (
        <div className="max-h-96 overflow-auto rounded-xl border">
          {rows.length === 0 ? (
            <p className="p-4 text-sm">No matching records.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <caption className="sr-only">
                {name} {action}
              </caption>
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="p-3">Record</th>
                  {columns.map((field) => (
                    <th className="p-3 capitalize" key={field}>
                      {label(field)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr className="border-t" key={index}>
                    <td className="p-3">
                      <div className="flex items-center gap-1">
                        {index + 1}
                        {actions(row).map((draft) => (
                          <Button
                            size="sm"
                            key={draft.action}
                            variant="outline"
                            onClick={() => next(draft)}
                          >
                            {draft.action}
                          </Button>
                        ))}
                      </div>
                    </td>
                    {columns.map((field) => (
                      <td className="min-w-28 max-w-72 break-words p-3" key={field}>
                        {typeof row[field] === "string" ? row[field] : JSON.stringify(row[field])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <details open={!rows}>
        <summary className="cursor-pointer text-xs text-muted-foreground">JSON response</summary>
        <pre role="status" className="mt-2 max-h-96 overflow-auto rounded-xl border p-4 text-xs">
          {JSON.stringify(result, null, 2)}
        </pre>
      </details>
    </div>
  );
}
function Operation({
  name,
  action,
  namespace,
  changeNamespace,
  draft,
  next,
}: {
  name: string;
  action: Action;
  namespace: string;
  changeNamespace: (value: string) => void;
  draft?: Draft;
  next: (draft: Draft) => void;
}) {
  const { request } = useConsole();
  const cache = useQueryClient();
  const { sessionId } = useSession();
  const wide = projectWide.has(name) && action.action !== "consume";
  const [values, setValues] = useState<Params>(() => ({
    ...action.sample,
    ...(name === "recovery" && action.action === "preview"
      ? { at: new Date((Math.floor(Date.now() / 1000) - 30) * 1000).toISOString() }
      : {}),
    ...draft?.params,
  }));
  const [raw, setRaw] = useState<string>();
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const set = (field: string, value: unknown) =>
    setValues((previous) => ({ ...previous, [field]: value }));
  const target = wide ? "default" : namespace;
  const run = useMutation({
    onSuccess: async () => {
      if (name === "flags" && !action.read)
        await cache.invalidateQueries({ queryKey: ["flag-versions", sessionId, namespace] });
    },
    mutationFn: async () => {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(target))
        throw Error("Enter a valid namespace.");
      return request(
        "services/" + target + "/" + name + "/" + action.action,
        "POST",
        raw === undefined ? values : JSON.parse(raw),
        undefined,
        undefined,
        90000,
      );
    },
  });
  return (
    <div className="grid min-w-0 gap-4">
      {name === "workflows" &&
        action.action === "start" &&
        raw === undefined &&
        Array.isArray(values.steps) && (
          <ol className="grid gap-2 sm:grid-cols-2">
            {values.steps.map((step, i) => (
              <li className="rounded-xl border p-3" key={i}>
                <div className="text-xs text-muted-foreground">Step {i + 1}</div>
                <Input
                  aria-label={"Step " + (i + 1)}
                  value={String(step?.name ?? "")}
                  onChange={(name) =>
                    set(
                      "steps",
                      (values.steps as Params[]).map((s, j) => (j === i ? { ...s, name } : s)),
                    )
                  }
                />
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={!!step?.approval}
                  onClick={() =>
                    set(
                      "steps",
                      (values.steps as Params[]).map((s, j) =>
                        j === i ? { ...s, approval: !s?.approval } : s,
                      ),
                    )
                  }
                >
                  {step?.approval ? "Requires approval" : "Worker task"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    set(
                      "steps",
                      (values.steps as Params[]).filter((_, j) => j !== i),
                    )
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
            <li>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  set("steps", [
                    ...(values.steps as Params[]),
                    { name: "step", approval: false, attempts: 3 },
                  ])
                }
              >
                Add step
              </Button>
            </li>
          </ol>
        )}
      <p className="text-sm">{action.description}</p>
      <code className="text-xs text-muted-foreground">
        {name === "agents" && !action.read
          ? "Dashboard review only"
          : "MCP · " + name + "-" + action.action}{" "}
        · {action.scope}
      </code>
      {name === "flags" ? (
        <p className="text-xs">Namespace · {namespace}</p>
      ) : wide ? (
        <p className="rounded-lg bg-muted p-3 text-xs">Applies to the current project.</p>
      ) : (
        <Input
          label={hints[name] ?? "Namespace"}
          value={namespace}
          onChange={(v) => {
            run.reset();
            changeNamespace(v);
          }}
          disabled={run.isPending}
        />
      )}
      {Object.keys(action.sample).length > 0 && (
        <fieldset className="grid min-w-0 gap-3 rounded-xl border p-4" disabled={run.isPending}>
          <legend className="px-1 text-xs font-medium text-muted-foreground">Parameters</legend>
          {raw !== undefined ? (
            <label className="grid gap-2 text-sm">
              JSON
              <textarea
                className="min-h-36 rounded-xl border bg-muted/50 p-4 font-mono text-xs"
                value={raw}
                onChange={(e) => {
                  run.reset();
                  setRaw(e.target.value);
                }}
                spellCheck={false}
              />
            </label>
          ) : (
            <>
              {Object.entries(action.sample).map(([field, sample]) => {
                const value = values[field];
                if (typeof sample === "boolean")
                  return (
                    <label key={field} className="flex items-center gap-2 text-sm capitalize">
                      <input
                        type="checkbox"
                        checked={Boolean(value)}
                        onChange={(e) => {
                          run.reset();
                          set(field, e.target.checked);
                        }}
                      />
                      {label(field)}
                    </label>
                  );
                if (typeof sample === "object" || field === "value")
                  return (
                    <label key={field} className="grid gap-1 text-sm capitalize">
                      {label(field)} (JSON)
                      <textarea
                        spellCheck={false}
                        aria-invalid={invalid.has(field)}
                        className="min-h-24 rounded-lg border bg-muted/50 p-3 font-mono text-xs"
                        defaultValue={JSON.stringify(value, null, 2)}
                        onChange={(e) => {
                          run.reset();
                          const errors = new Set(invalid);
                          try {
                            set(field, JSON.parse(e.target.value));
                            errors.delete(field);
                          } catch {
                            errors.add(field);
                          }
                          setInvalid(errors);
                        }}
                      />
                      {invalid.has(field) && <span role="alert">Invalid JSON</span>}
                    </label>
                  );
                return (
                  <Input
                    key={field}
                    label={label(field)}
                    value={String(value)}
                    type={typeof sample === "number" ? "number" : "text"}
                    onChange={(v) => {
                      run.reset();
                      set(field, typeof sample === "number" && v !== "" ? Number(v) : v);
                    }}
                  />
                );
              })}
              <Button
                size="sm"
                variant="ghost"
                disabled={!!invalid.size}
                onClick={() => setRaw(JSON.stringify(values, null, 2))}
              >
                Edit as JSON
              </Button>
            </>
          )}
        </fieldset>
      )}
      <Button
        disabled={run.isPending || !!invalid.size}
        onClick={() => {
          if (
            action.read ||
            window.confirm(
              "Apply " +
                name +
                " / " +
                action.action +
                " in " +
                (wide ? "the current project" : namespace) +
                "?",
            )
          )
            run.mutate();
        }}
      >
        <Play size={14} />
        {run.isPending ? "Running…" : action.action}
      </Button>
      {run.error && <p role="alert">{run.error.message}</p>}
      {run.isSuccess && (
        <Results name={name} action={action.action} result={run.data} next={next} />
      )}
    </div>
  );
}
export function ServicesPage({ flagsOnly = false }: { flagsOnly?: boolean }) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const [search, filter] = useState(""),
    [selected, select] = useState(""),
    [namespace, changeNamespace] = useState("default"),
    [draft, next] = useState<Draft>();
  const query = useQuery<Service[]>({
    queryKey: ["services", sessionId],
    queryFn: () => request("services"),
  });
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!query.data) return <p role="status">Loading services…</p>;
  const visible = query.data.filter((s) => s.name.includes(search.toLowerCase()));
  const service = flagsOnly
    ? query.data.find((s) => s.name === "flags")
    : (visible.find((s) => s.name === selected) ?? visible[0]);
  const action = service?.actions.find((a) => a.action === draft?.action) ?? service?.actions[0];
  const operations = service && action && (
    <details
      key={service.name}
      open={service.name !== "flags"}
      className={
        service.name === "flags" ? "rounded-2xl border bg-card p-4 open:space-y-4" : undefined
      }
    >
      <summary
        className={
          service.name === "flags" ? "cursor-pointer text-sm text-muted-foreground" : "hidden"
        }
      >
        Advanced operations · REST and MCP
      </summary>
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-1">
          {service.actions.map((a) => (
            <Button
              key={a.action}
              size="sm"
              variant={a === action ? "primary" : "outline"}
              aria-pressed={a === action}
              onClick={() => next({ action: a.action, params: {} })}
            >
              {a.action}
            </Button>
          ))}
        </div>
        <Operation
          key={service.name + "/" + action.action + (service.name === "flags" ? namespace : "")}
          name={service.name}
          action={action}
          namespace={namespace}
          changeNamespace={changeNamespace}
          draft={draft}
          next={next}
        />
      </div>
    </details>
  );
  if (flagsOnly)
    return (
      <div className="grid min-w-0 gap-5">
        <FlagVersions key={namespace} namespace={namespace} open={changeNamespace} />
        {operations}
      </div>
    );
  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
      <Card size="compact">
        <CardContent className="grid gap-1">
          <Input
            leftIcon={<Search size={14} />}
            aria-label="Find a service"
            placeholder="Find a service"
            value={search}
            onChange={(v) => {
              filter(v);
              next(undefined);
              changeNamespace("default");
            }}
          />
          {visible.map((s) => (
            <Button
              className="justify-start capitalize"
              aria-pressed={s === service}
              key={s.name}
              variant={s === service ? "secondary" : "ghost"}
              onClick={() => {
                select(s.name);
                next(undefined);
                changeNamespace("default");
              }}
            >
              {s.name.replaceAll("-", " ")}
            </Button>
          ))}
        </CardContent>
      </Card>
      {service && action ? (
        <Card className="min-w-0">
          {service.name !== "flags" && (
            <CardHeader>
              <CardTitle className="capitalize">{service.name.replaceAll("-", " ")}</CardTitle>
            </CardHeader>
          )}
          <CardContent className="grid min-w-0 gap-4">
            {service.name === "flags" && (
              <FlagVersions key={namespace} namespace={namespace} open={changeNamespace} />
            )}
            {operations}
          </CardContent>
        </Card>
      ) : (
        <p>No matching services.</p>
      )}
    </div>
  );
}
