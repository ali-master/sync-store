import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, GitCommitHorizontal, GitMerge, History, RotateCcw, Plus } from "lucide-react";
import { Button } from "./motion/button/base";
import { Input } from "./motion/input";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";
import type { Flag, FlagHead, FlagDelta, FlagCommit } from "../../../../packages/flags/src";

type Page<T> = { items: T[]; next: number | null; total: number };
const empty: Flag = { name: "", enabled: false, percent: 0, users: [] };
const selectStyle = "min-w-0 max-w-full rounded-lg border bg-background px-3 py-2 text-sm";
function Pager({
  offset,
  next,
  move,
}: {
  offset: number;
  next: number | null;
  move: (n: number) => void;
}) {
  if (!offset && next === null) return null;
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={!offset} onClick={() => move(offset - 10)}>
        Previous
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={next === null}
        onClick={() => next !== null && move(next)}
      >
        Next
      </Button>
    </div>
  );
}

function FlagRepository({ namespace }: { namespace: string }) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const cache = useQueryClient();
  const root = ["flag-versions", sessionId, namespace];
  const call = (action: string, data: unknown) =>
    request("services/" + namespace + "/flags/" + action, "POST", data);
  const [branch, setBranch] = useState("main");
  const [detached, inspect] = useState<number>();
  const [offset, page] = useState(0);
  const [auditOffset, auditPage] = useState(0);
  const [compare, setCompare] = useState(false);
  const [fork, setFork] = useState("");
  const [draft, edit] = useState<Flag>();
  const [base, setBase] = useState<{ version: number; existing: boolean }>();
  const [users, setUsers] = useState("");
  const [message, setMessage] = useState("");
  const [before, setBefore] = useState<number>();
  const [filter, setFilter] = useState("");
  const [name, setName] = useState("");
  const heads = useQuery<FlagHead[]>({
    queryKey: [...root, "branches"],
    queryFn: () => call("branches", {}),
    staleTime: Infinity,
  });
  const head = heads.data?.find((h) => h.branch === branch)?.version;
  const main = heads.data?.find((h) => h.branch === "main")?.version;
  const version = detached ?? head;
  const checkout = useQuery<Page<Flag>>({
    queryKey: [...root, "checkout", version, offset],
    enabled: version !== undefined,
    queryFn: () => call("checkout", { ref: version, offset }),
    staleTime: Infinity,
  });
  const history = useQuery<{ items: FlagCommit[]; before: number | null }>({
    queryKey: [...root, "history", name, before],
    queryFn: () => call("history", { name: name || undefined, before }),
  });
  const changes = useQuery<Page<FlagDelta> & Partial<FlagCommit>>({
    queryKey: [...root, "audit", version, auditOffset, compare, main],
    enabled: version !== undefined,
    queryFn: () =>
      compare
        ? call("diff", { from: main, to: version, offset: auditOffset })
        : call("audit", { version, offset: auditOffset }),
    staleTime: Infinity,
  });
  const switchTo = (target: string, revision?: number) => {
    setBranch(target);
    inspect(revision);
    page(0);
    auditPage(0);
    setCompare(false);
    edit(undefined);
    setMessage("");
    setFork("");
  };
  const mutation = useMutation({
    mutationFn: ({ action, data }: { action: string; data: unknown }): Promise<FlagHead> =>
      call(action, data),
    onSuccess: async (result) => {
      await cache.invalidateQueries({ queryKey: root });
      setBefore(undefined);
      switchTo(result.branch);
    },
  });
  const apply = (action: string, data: object, confirm: string) => {
    if (window.confirm(confirm)) mutation.mutate({ action, data });
  };
  const start = (item: Flag) => {
    if (version === undefined) return;
    setBase({ version, existing: item !== empty });
    edit(item);
    setUsers(item.users.join("\n"));
    setMessage("");
  };
  const viewOnly = detached !== undefined;
  const error = mutation.error ?? heads.error ?? history.error ?? changes.error ?? checkout.error;
  const busy = mutation.isPending;
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-3">
        <GitBranch size={16} />
        <select
          aria-label="Flag branch"
          className={selectStyle}
          value={branch}
          disabled={busy || !!draft}
          onChange={(e) => switchTo(e.target.value)}
        >
          {heads.data?.map((h) => (
            <option key={h.branch} value={h.branch}>
              {h.branch} · v{h.version}
            </option>
          ))}
        </select>
        <span className="rounded-full bg-background px-3 py-1 text-xs font-medium">
          {viewOnly ? "Snapshot" : branch === "main" ? "Published" : "Draft branch"} · v
          {version ?? "…"}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !!draft}
          onClick={() => {
            switchTo(branch);
            mutation.reset();
            void cache.invalidateQueries({ queryKey: root });
          }}
        >
          <RotateCcw size={14} />
          {viewOnly ? "Back to branch" : "Refresh"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {version !== undefined && head !== undefined && main !== undefined && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <Input
              label={"Branch from v" + version}
              placeholder="release/next"
              value={fork}
              disabled={busy || !!draft}
              onChange={setFork}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!fork.trim() || busy || !!draft}
              onClick={() =>
                apply(
                  "branch",
                  { branch: fork.trim(), from: version, message: "Fork from v" + version },
                  "Create " + fork + " from v" + version + "?",
                )
              }
            >
              <GitBranch size={14} />
              Create branch
            </Button>
            {viewOnly && version !== head && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  apply(
                    "restore",
                    {
                      branch,
                      expectedVersion: head,
                      from: version,
                      message: "Restore v" + version,
                    },
                    "Restore all flags from v" + version + " to " + branch + " as a new commit?",
                  )
                }
              >
                <RotateCcw size={14} />
                Restore to {branch}
              </Button>
            )}
            {!viewOnly && branch !== "main" && (
              <Button
                size="sm"
                disabled={busy || !!draft}
                onClick={() =>
                  apply(
                    "merge",
                    {
                      branch: "main",
                      expectedVersion: main,
                      source: branch,
                      sourceVersion: version,
                      message: "Merge " + branch + " into main",
                    },
                    "Publish " + branch + " v" + version + " into main v" + main + "?",
                  )
                }
              >
                <GitMerge size={14} />
                Merge into main
              </Button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">
              Flags <span className="text-sm text-muted-foreground">{checkout.data?.total}</span>
            </h3>
            {!viewOnly && (
              <Button size="sm" disabled={busy || !!draft} onClick={() => start(empty)}>
                <Plus size={14} />
                New flag
              </Button>
            )}
          </div>
          {draft && base && (
            <div className="grid gap-3 rounded-xl border p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Flag name"
                  value={draft.name}
                  disabled={busy || base?.existing}
                  onChange={(name) => edit({ ...draft, name })}
                />
                <Input
                  label="Rollout (%)"
                  type="number"
                  min={0}
                  max={100}
                  disabled={busy}
                  value={String(draft.percent)}
                  onChange={(n) => edit({ ...draft, percent: Number(n) })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  disabled={busy}
                  onChange={(e) => edit({ ...draft, enabled: e.target.checked })}
                />
                Enabled
              </label>
              <label className="grid gap-1 text-sm">
                Early access user IDs, one per line
                <textarea
                  disabled={busy}
                  className="rounded-lg border bg-background p-2 font-mono text-xs"
                  value={users}
                  onChange={(e) => setUsers(e.target.value)}
                />
              </label>
              <Input label="Commit message" value={message} onChange={setMessage} disabled={busy} />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={busy || !message.trim() || !draft.name}
                  onClick={() =>
                    apply(
                      "commit",
                      {
                        branch,
                        expectedVersion: base.version,
                        createOnly: !base.existing,
                        message,
                        changes: [{ ...draft, users: users.split("\n").filter(Boolean) }],
                      },
                      "Commit " + draft.name + " to " + branch + " v" + base.version + "?",
                    )
                  }
                >
                  <GitCommitHorizontal size={14} />
                  Commit to {branch}
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => edit(undefined)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          <div className="divide-y rounded-xl border">
            {checkout.data?.items.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">No flags in this snapshot.</p>
            )}
            {checkout.data?.items.map((f) => (
              <div key={f.name} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <div className="min-w-28 flex-1">
                  <strong className="break-all">{f.name}</strong>
                  <p className="text-xs text-muted-foreground">
                    {f.enabled ? "Enabled" : "Disabled"} · {f.percent}% · {f.users.length} early
                    access
                  </p>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-emerald-500 motion-safe:transition-all"
                      style={{ width: (f.enabled ? f.percent : 0) + "%" }}
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFilter(f.name);
                    setName(f.name);
                    setBefore(undefined);
                  }}
                >
                  History
                </Button>
                {!viewOnly && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !!draft}
                      onClick={() => start(f)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || !!draft}
                      onClick={() =>
                        apply(
                          "commit",
                          {
                            branch,
                            expectedVersion: version,
                            message: "Remove " + f.name,
                            changes: [{ name: f.name, remove: true }],
                          },
                          "Remove " + f.name + " from " + branch + "?",
                        )
                      }
                    >
                      Remove
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
          {checkout.data && <Pager offset={offset} next={checkout.data.next} move={page} />}
          <div className="grid min-w-0 gap-2 rounded-xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">
                {compare ? "Diff · main v" + main + " → v" + version : "Audit · v" + version}
              </h3>
              {version !== main && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={compare}
                  onClick={() => {
                    auditPage(0);
                    setCompare(!compare);
                  }}
                >
                  {compare ? "Show audit" : "Compare with main"}
                </Button>
              )}
            </div>
            {!compare && changes.data && (
              <div className="break-words text-xs text-muted-foreground">
                <p>
                  {changes.data.message} · {changes.data.branch} · {changes.data.via} ·{" "}
                  {changes.data.at && new Date(changes.data.at).toLocaleString()}
                </p>
                <p>
                  Key · {changes.data.actor ?? "Baseline"}{" "}
                  {changes.data.operator && " · SSO " + changes.data.operator}
                </p>
                {changes.data.parent != null && (
                  <p>
                    Parent v{changes.data.parent}
                    {changes.data.mergedFrom != null && " · merged v" + changes.data.mergedFrom}
                    {changes.data.restoredFrom != null &&
                      " · restored v" + changes.data.restoredFrom}
                  </p>
                )}
              </div>
            )}
            {changes.data?.total === 0 && (
              <p className="text-xs text-muted-foreground">No field changes.</p>
            )}
            {changes.data?.items.map((row) => (
              <div key={row.name} className="grid gap-1 border-t pt-2 text-xs">
                <strong>
                  {row.name} · {row.action}
                </strong>
                {row.fields.map((field) => (
                  <div key={field.field} className="grid min-w-0 gap-1 sm:grid-cols-[5rem_1fr_1fr]">
                    <span>{field.field}</span>
                    <del className="max-h-24 overflow-auto break-all rounded bg-rose-500/10 p-1 font-mono">
                      {JSON.stringify(field.before)}
                    </del>
                    <ins className="max-h-24 overflow-auto break-all rounded bg-emerald-500/10 p-1 font-mono no-underline">
                      {JSON.stringify(field.after)}
                    </ins>
                  </div>
                ))}
              </div>
            ))}
            {changes.data && (
              <Pager offset={auditOffset} next={changes.data.next} move={auditPage} />
            )}
          </div>
        </>
      )}
      <h3 className="flex items-center gap-2 font-semibold">
        <History size={16} />
        Commit history · all branches
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Filter by flag name"
          placeholder="Exact flag name"
          value={filter}
          onChange={setFilter}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setBefore(undefined);
            setName(filter);
          }}
        >
          Filter
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setBefore(undefined);
            setFilter("");
            setName("");
          }}
        >
          Reset
        </Button>
      </div>
      <div className="max-h-80 divide-y overflow-auto rounded-xl border">
        {history.data?.items.map((c) => (
          <div key={c.version} className="flex items-center gap-3 p-3">
            <GitCommitHorizontal className="shrink-0 text-muted-foreground" size={16} />
            <div className="min-w-0 flex-1 break-words text-sm">
              <strong>
                v{c.version} · {c.branch}
              </strong>{" "}
              {c.message}
              <p className="text-xs text-muted-foreground">
                {c.action} · {new Date(c.at).toLocaleString()}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !!draft}
              onClick={() => switchTo(branch, c.version)}
            >
              Checkout v{c.version}
            </Button>
          </div>
        ))}
        {history.data?.items.length === 0 && <p className="p-3 text-sm">No matching commits.</p>}
      </div>
      {history.data?.before != null && (
        <Button size="sm" variant="ghost" onClick={() => setBefore(history.data!.before!)}>
          Older commits
        </Button>
      )}
    </div>
  );
}

export function FlagVersions({
  namespace,
  open,
}: {
  namespace: string;
  open: (namespace: string) => void;
}) {
  const [input, setInput] = useState(namespace);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <Input label="Flag namespace" value={input} onChange={setInput} />
        <Button
          size="sm"
          variant="outline"
          disabled={!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(input) || input === namespace}
          onClick={() => open(input)}
        >
          Open namespace
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Active namespace · {namespace} · Only main serves live evaluations.
      </p>
      <FlagRepository key={namespace} namespace={namespace} />
    </div>
  );
}
