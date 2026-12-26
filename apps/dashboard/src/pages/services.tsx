import { ServiceHeading } from "@/components/service-directory";
import { CodeBlock } from "@/components/agents/code-block";
import { groups, groupFor, matchesService } from "@/lib/service-groups";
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
  "capacity",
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
  const data = (result ?? {}) as Record<string, unknown>;
  const records = data.entries ?? data.Resources ?? data.events ?? data.attempts ?? data.fields;
  const rows = Array.isArray(result)
    ? result
    : Array.isArray(summary?.items)
      ? summary.items
      : Array.isArray(records)
        ? records
        : undefined;
  const columns = rows ? [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))] : [];
  const traceStart =
    name === "telemetry" && action === "trace" && rows?.length ? Date.parse(rows[0].at) : 0;
  const traceRange =
    traceStart && rows
      ? Math.max(1, ...rows.map((item) => Date.parse(item.at) - traceStart + item.elapsed))
      : 1;
  function actions(row: Params): Draft[] {
    const id = row.id ?? row._id;
    switch (name + "/" + action) {
      case "version-control/proposals":
        return row.merged
          ? [{ action: "snapshot", params: { revision: row.merged } }]
          : [
              {
                action: "diff",
                params: { branch: row.branch, source: row.source, target: row.target },
              },
            ];
      case "languages/routes":
        return [{ action: "contract", params: { name: row.name } }];
      case "version-control/history":
        return [{ action: "snapshot", params: { revision: row.revision } }];
      case "identity/list":
        return typeof row.active === "boolean"
          ? [{ action: "status", params: { id, active: !row.active } }]
          : [];
      case "backup/history":
        return ["verify", "stage", "offsite"].map((action) => ({ action, params: { id } }));
      case "telemetry/recent":
        return [{ action: "trace", params: { traceId: row.traceId } }];
      case "workload-identity/list":
        return [{ action: "revoke", params: { id } }];
      case "plugin-sdk/list":
        return row.revokedAt
          ? []
          : ["run", "revoke"].map((action) => ({
              action,
              params: { name: row.name, version: row.version },
            }));
      case "resilience/status":
        return [{ action: "reset", params: { name: row.name } }];
      case "cli/commands":
        return [{ action: "describe", params: { service: row.service, action: row.action } }];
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
      {typeof data.source === "string" && name === "languages" && (
        <CodeBlock filename="SyncStore" code={data.source} />
      )}
      {name === "backup" && action === "offsite" && typeof data.digest === "string" && (
        <Button
          variant="outline"
          onClick={() => next({ action: "drill", params: { digest: data.digest } })}
        >
          Stage verified recovery drill
        </Button>
      )}
      {name === "version-control" && action === "diff" && rows && (
        <div className="grid gap-3">
          {rows.map((row) => (
            <section className="rounded-lg border p-3" key={row.path}>
              <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                <code>{row.path}</code>
                {row.conflict && <strong className="text-destructive">Conflict</strong>}
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                {["before", "after"].map((key, i) => (
                  <div
                    key={key}
                    className={
                      i
                        ? "min-w-0 rounded bg-emerald-500/10 p-2"
                        : "min-w-0 rounded bg-rose-500/10 p-2"
                    }
                  >
                    <span className="font-semibold">{i ? "Proposed" : "Current"}</span>
                    <pre className="mt-2 max-h-56 overflow-auto">
                      {JSON.stringify(row[key], null, 2) ?? "Absent"}
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {name === "telemetry" && action === "trace" && rows?.length ? (
        <div className="grid gap-2 rounded-xl border p-3">
          <h3 className="text-sm font-medium">Trace waterfall</h3>
          {rows.map((row, i) => {
            const start = traceStart,
              range = traceRange;
            return (
              <div key={row.spanId ?? i} className="grid gap-1 text-xs">
                <div className="flex justify-between gap-2">
                  <code>{row.name}</code>
                  <span>{Number(row.elapsed).toFixed(2)} ms</span>
                </div>
                <div className="relative h-2 rounded bg-muted">
                  <div
                    className={
                      "absolute h-full min-w-px rounded " +
                      (row.failed ? "bg-rose-500" : row.slow ? "bg-amber-500" : "bg-teal-500")
                    }
                    style={{
                      left: ((Date.parse(row.at) - start) * 100) / range + "%",
                      width: (row.elapsed * 100) / range + "%",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {name === "plugin-sdk" && action === "run" && typeof data.value === "number" && (
        <div className="rounded-xl border bg-muted p-5 text-3xl font-semibold tabular-nums">
          {data.value.toLocaleString()}
          {data.widget === "percent" ? "%" : ""}
        </div>
      )}
      {name === "permissions" && action === "show" && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => next({ action: "simulate", params: { policy: data.policy } })}
          >
            Simulate current policy
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              next({
                action: "save",
                params: {
                  organization: data.organization === true,
                  policy: data.policy,
                  version: data.version,
                },
              })
            }
          >
            Edit revision {String(data.version)}
          </Button>
        </div>
      )}
      {name === "workflows" && (data.state === "running" || data.state === "waiting") && (
        <Button
          variant="outline"
          onClick={() =>
            next({
              action: "advance",
              params: {
                id: data.id,
                version: data.version,
                result: data.state === "waiting" ? "approve" : "success",
              },
            })
          }
        >
          Review next step
        </Button>
      )}
      {name === "cdc" && data.batch != null && (
        <Button
          variant="outline"
          onClick={() => next({ action: "ack", params: { batch: data.batch } })}
        >
          Review acknowledgement
        </Button>
      )}
      {name === "capacity" && rows && (
        <Card>
          <CardHeader>
            <CardTitle>Hourly traffic · UTC</CardTitle>
            <p className="text-sm text-muted-foreground">
              {Number(data.peak).toLocaleString()} peak requests · {Number(data.hoursAtCapacity)}{" "}
              hours at or above {Number(data.threshold).toLocaleString()}
            </p>
          </CardHeader>
          <CardContent>
            {!rows.length ? (
              <p>No telemetry for this window</p>
            ) : (
              <ol className="flex h-24 items-end gap-px" aria-label="Recorded hours">
                {rows.map((row) => {
                  const title =
                    row.hour +
                    " · " +
                    row.requests +
                    " requests · " +
                    row.rejected +
                    " quota rejections" +
                    (row.overThreshold ? " · threshold reached" : "");
                  return (
                    <li
                      key={row.hour}
                      title={title}
                      aria-label={title}
                      className={
                        "min-h-1 flex-1 rounded-t-sm " +
                        (row.overThreshold ? "bg-amber-500" : "bg-teal-500")
                      }
                      style={{
                        height: (100 * row.requests) / Math.max(Number(data.peak), 1) + "%",
                      }}
                    />
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      )}
      {name === "experiments" && data.stopReason === "safety" && (
        <p role="status" className="text-sm font-medium text-amber-700 dark:text-amber-300">
          Stopped at the failure limit. No significance test was performed.
        </p>
      )}
      {name === "experiments" && rows && (
        <div className="grid gap-2">
          {rows.map((row) => (
            <div
              key={row.variant}
              className="grid grid-cols-[7rem_1fr_4rem] items-center gap-3 text-xs"
            >
              <span className="truncate">
                {row.variant}
                {row.comparison?.significant && (
                  <strong className="block text-xs text-teal-600">Significant</strong>
                )}
              </span>
              <meter
                aria-label={row.variant + " conversion rate"}
                className="w-full"
                min={0}
                max={1}
                value={row.conversion ?? 0}
              />
              <span className="text-right tabular-nums">
                {row.conversion == null ? "—" : (row.conversion * 100).toFixed(1) + "%"}
              </span>
            </div>
          ))}
        </div>
      )}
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
              <li className="grid gap-2 rounded-xl border p-3" key={i}>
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
                <label className="flex items-center justify-between gap-2 text-xs">
                  Attempts
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="w-16 rounded-lg border p-2"
                    value={step?.attempts ?? 1}
                    onChange={(event) =>
                      set(
                        "steps",
                        (values.steps as Params[]).map((s, j) =>
                          j === i ? { ...s, attempts: event.target.valueAsNumber } : s,
                        ),
                      )
                    }
                  />
                </label>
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
                if (name === "workflows" && field === "steps") return null;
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
  const visible = query.data.filter((s) => matchesService(s.name, search));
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
          key={
            sessionId +
            "/" +
            service.name +
            "/" +
            action.action +
            (service.name === "flags" ? namespace : "")
          }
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
          <div className="grid max-h-[60vh] gap-1 overflow-y-auto">
            {["Core services", ...groups.map((g) => g.title)].map((title) => {
              const entries = visible.filter(
                (s) => (groupFor(s.name)?.title ?? "Core services") === title,
              );
              if (!entries.length) return null;
              return (
                <section key={title} className="grid gap-1">
                  <h3 className="sticky top-0 z-10 bg-background px-2 py-2 text-xs font-medium text-muted-foreground">
                    {title}
                  </h3>
                  {entries.map((s) => (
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
                </section>
              );
            })}
          </div>
        </CardContent>
      </Card>
      {service && action ? (
        <Card className="min-w-0">
          {service.name !== "flags" && (
            <CardHeader>
              <ServiceHeading name={service.name} count={service.actions.length} />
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
