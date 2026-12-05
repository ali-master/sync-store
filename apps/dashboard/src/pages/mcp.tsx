import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  KeyRound,
  SlidersHorizontal,
  History,
  ChevronRight,
  CircleCheck,
  CircleSlash,
} from "lucide-react";
import { McpActivity } from "./mcp-activity";
import "./mcp.css";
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
  const savedKeys = policy.keys.join(", ");
  const [keys, setKeys] = useState(savedKeys);
  const [enabled, setEnabled] = useState(policy.enabled);
  useEffect(() => setKeys(savedKeys), [savedKeys]);
  useEffect(() => setEnabled(policy.enabled), [policy.enabled]);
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
    <Card size="compact" className="mcp-editor">
      <CardHeader>
        <div className="mcp-kicker">
          <KeyRound size={14} /> ACCESS POLICY · {policy.kind}
        </div>
        <CardTitle className="break-all font-mono">{policy.name}</CardTitle>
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
        <span role="status" className="text-sm">
          {save.error?.message || (save.isSuccess ? "Permissions saved" : "")}
        </span>
      </CardContent>
    </Card>
  );
}
export function McpPage() {
  const { request } = useConsole(),
    { sessionId } = useSession();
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
  const overview = useQuery<Report>({
    queryKey: ["mcp-control", sessionId, "", "", ""],
    queryFn: ({ signal }) => request("mcp-control", "GET", undefined, undefined, signal),
    refetchInterval: 30000,
  });
  const data = query.data;
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!data) return <p role="status">Loading MCP activity…</p>;
  const tools = data.tools.filter((t) => t.name.includes(search.toLowerCase())),
    active = tools.find((t) => t.name === selected) ?? tools[0];
  return (
    <div className="mcp-page grid min-w-0 gap-5">
      <McpActivity series={overview.data?.series ?? data.series} />
      <Card>
        <CardHeader>
          <div className="mcp-section-title">
            <SlidersHorizontal />
            <CardTitle>Tool permissions</CardTitle>
            <span>{data.tools.length} entries</span>
          </div>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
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
                  className="mcp-tool-row justify-start"
                  aria-pressed={t.name === active?.name}
                  onClick={() => select(t.name)}
                >
                  {t.enabled ? (
                    <CircleCheck aria-label="Enabled" />
                  ) : (
                    <CircleSlash aria-label="Disabled" />
                  )}
                  <span>{t.name}</span>
                  <ChevronRight aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
          {active ? (
            <PolicyEditor key={active.name} policy={active} refresh={query.refetch} />
          ) : (
            <p>No matching tools.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="mcp-section-title">
            <History />
            <CardTitle>Execution history</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-3">
          <div className="mcp-filters flex flex-wrap gap-1">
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
            {[
              "",
              "started",
              "success",
              "failed",
              "denied",
              "received",
              "rejected",
              "policy-updated",
            ].map((value) => (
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
            ))}
          </div>
          <Table
            data={data.events}
            getRowId={(e) => e._id}
            columns={[
              { key: "at", header: "Time", cell: (e) => new Date(e.at).toLocaleString() },
              { key: "name", header: "Tool", cell: (e) => e.meta.name },
              {
                key: "status",
                header: "Outcome",
                cell: (e) => (
                  <span className="mcp-outcome" data-status={e.status}>
                    {e.status}
                  </span>
                ),
              },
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
