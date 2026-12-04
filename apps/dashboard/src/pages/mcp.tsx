import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/motion/card";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Switch } from "@/components/motion/switch";
import { Table } from "@/components/motion/table";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";

type Policy = { name: string; kind: string; enabled: boolean; keys: string[] };
type Event = {
  _id: string;
  at: string;
  id: string;
  meta: { name: string };
  project: string;
  keyId: string;
  status: string;
  durationMs: number;
};
type Report = {
  tools: Policy[];
  events: Event[];
  series: { _id: { hour: string; status: string }; count: number }[];
  next: string | null;
};

function PolicyEditor({ policy, refresh }: { policy: Policy; refresh: () => Promise<unknown> }) {
  const { request } = useConsole();
  const [keys, setKeys] = useState(policy.keys.join(", "));
  const [enabled, setEnabled] = useState(policy.enabled);
  const save = useMutation({
    mutationFn: () =>
      request("mcp-control/" + encodeURIComponent(policy.name), "PUT", {
        enabled,
        keys: keys
          .split(",")
          .map((key) => key.trim())
          .filter(Boolean),
      }),
    onSuccess: refresh,
  });
  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle>{policy.name}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Switch checked={enabled} onCheckedChange={setEnabled} label="Enabled" />
        <label>
          Allowed key IDs
          <Input value={keys} onChange={setKeys} placeholder="All authorized keys" />
        </label>
        <small>Separate key IDs with commas. Empty allows every key with the required scope.</small>
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          Save permissions
        </Button>
        <span role="status">
          {save.error?.message || (save.isSuccess ? "Permissions saved" : "")}
        </span>
      </CardContent>
    </Card>
  );
}
export function McpPage() {
  const { request } = useConsole(),
    { sessionId } = useSession(),
    reduce = useReducedMotion();
  const [search, setSearch] = useState(""),
    [selected, select] = useState(""),
    [cursor, page] = useState(""),
    [status, filterStatus] = useState(""),
    [name, filterName] = useState("");
  const params = new URLSearchParams();
  if (cursor) params.set("before", cursor);
  if (status) params.set("status", status);
  if (name) params.set("name", name);
  const query = useQuery<Report>({
    queryKey: ["mcp-control", sessionId, cursor, status, name],
    queryFn: ({ signal }) =>
      request("mcp-control?" + params.toString(), "GET", undefined, undefined, signal),
    refetchInterval: cursor ? false : 30000,
  });
  const data = query.data;
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!data) return <p role="status">Loading MCP activity…</p>;
  const tools = data.tools.filter((t) => t.name.includes(search.toLowerCase())),
    active = tools.find((t) => t.name === selected) ?? tools[0];
  const hour = 3600000,
    end = Math.floor(Date.now() / hour) * hour;
  const buckets = Array.from({ length: 24 }, (_, i) => {
    const at = end - (23 - i) * hour;
    return {
      at,
      count:
        data.series.find((s) => Date.parse(s._id.hour) === at && s._id.status === "started")
          ?.count ?? 0,
    };
  });
  const peak = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <div className="grid gap-5">
      <Card className="overflow-hidden border-teal-700/40 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 text-white">
        <CardHeader>
          <CardTitle>Invocation activity</CardTitle>
          <span className="text-sm text-teal-200">Hourly volume · last 24 hours</span>
        </CardHeader>
        <CardContent>
          <div className="flex h-24 items-end gap-1">
            {buckets.map((b) => (
              <motion.div
                key={b.at}
                className="flex-1 rounded-t bg-gradient-to-t from-teal-600 to-teal-200"
                title={new Date(b.at).toLocaleTimeString() + " · " + b.count + " calls"}
                initial={reduce ? false : { height: 0 }}
                animate={{ height: Math.max(3, (96 * b.count) / peak) }}
                transition={{ duration: reduce ? 0 : 0.35 }}
              />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-6">
            {["started", "success", "failed", "denied"].map((status) => (
              <div key={status}>
                <strong className="block text-2xl tabular-nums">
                  {data.series
                    .filter((s) => s._id.status === status)
                    .reduce((sum, s) => sum + s.count, 0)}
                </strong>
                <small className="capitalize text-teal-200">{status}</small>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Tool permissions</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <Input
              aria-label="Find a tool"
              placeholder="Find a tool…"
              value={search}
              onChange={setSearch}
            />
            <div className="mt-2 grid max-h-64 gap-1 overflow-auto">
              {tools.map((t) => (
                <Button
                  key={t.name}
                  variant={t.name === active?.name ? "secondary" : "ghost"}
                  className="justify-start"
                  aria-pressed={t.name === active?.name}
                  onClick={() => select(t.name)}
                >
                  {t.name} · {t.enabled ? "Enabled" : "Disabled"}
                </Button>
              ))}
            </div>
          </div>
          {active ? (
            <PolicyEditor key={JSON.stringify(active)} policy={active} refresh={query.refetch} />
          ) : (
            <p>No matching tools.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Execution history</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              variant={name ? "secondary" : "outline"}
              disabled={!active && !name}
              onClick={() => {
                page("");
                filterName(name ? "" : active!.name);
              }}
            >
              {name ? "Clear tool filter · " + name : "Filter by selected tool"}
            </Button>
            {["", "success", "failed", "denied", "received", "rejected", "policy-updated"].map(
              (value) => (
                <Button
                  key={value}
                  variant={value === status ? "secondary" : "ghost"}
                  aria-pressed={value === status}
                  onClick={() => {
                    page("");
                    filterStatus(value);
                  }}
                >
                  {value || "All events"}
                </Button>
              ),
            )}
          </div>
          <Table
            data={data.events}
            getRowId={(e) => e._id}
            columns={[
              { key: "at", header: "Time", cell: (e) => new Date(e.at).toLocaleString() },
              { key: "name", header: "Tool", cell: (e) => e.meta.name },
              { key: "status", header: "Outcome" },
              { key: "durationMs", header: "Elapsed (ms)" },
              { key: "project", header: "Project" },
              { key: "keyId", header: "Key ID" },
              { key: "id", header: "Invocation ID" },
            ]}
            emptyState="No recorded executions."
          />
          <div className="flex gap-2">
            <Button
              onClick={() => {
                page("");
                void query.refetch();
              }}
            >
              Latest events
            </Button>
            <Button disabled={!data.next} onClick={() => page(data.next!)}>
              Older events
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
