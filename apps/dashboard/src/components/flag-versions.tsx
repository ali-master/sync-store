import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  ChevronDown,
  ChevronRight,
  Clock3,
  Flag as FlagIcon,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GitMerge,
  History,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "./motion/button/base";
import { Card } from "./motion/card";
import { Input } from "./motion/input";
import { Switch } from "./motion/switch";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";
import { BranchGraph, branchColor } from "./flag-graph";
import {
  FlagPager,
  FlagWorkflow,
  type FlagDialog,
  type Intent,
  type FlagPage,
} from "./flag-workflows";
import type { Flag, FlagHead, FlagCommit } from "../../../../packages/flags/src";

function Rollout({ flag }: { flag: Flag }) {
  const reduced = useReducedMotion();
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <div
        className="relative h-3 w-16 overflow-hidden bg-muted @md:w-[76px] @2xl:w-28"
        style={{ maskImage: "repeating-linear-gradient(90deg,black 0 3%,transparent 3% 5%)" }}
      >
        <motion.div
          key={flag.name}
          className={"h-full " + (flag.enabled ? "bg-primary" : "bg-muted-foreground/50")}
          initial={reduced ? false : { width: 0 }}
          animate={{ width: flag.percent + "%" }}
          transition={{ duration: reduced ? 0 : 0.45, ease: "easeOut" }}
        />
      </div>
      <span className="font-medium">{flag.percent}%</span>
    </div>
  );
}

function CommitList({
  rows,
  heads,
  selected,
  checkout,
  audit,
}: {
  rows: FlagCommit[];
  heads: FlagHead[];
  selected: number;
  checkout: (version: number) => void;
  audit: (version: number) => void;
}) {
  return (
    <ol className="mx-4">
      {rows.map((c) => {
        const Icon =
          c.action === "merge"
            ? GitMerge
            : c.action === "branch"
              ? GitBranch
              : c.action === "restore"
                ? RotateCcw
                : GitCommitHorizontal;
        const color = branchColor(c.branch, heads);
        return (
          <li
            key={c.version}
            className="group relative flex min-w-0 items-center gap-1 border-b last:border-0"
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg py-3 text-left hover:text-primary"
              aria-label={"Checkout v" + c.version}
              aria-current={c.version === selected ? "true" : undefined}
              onClick={() => checkout(c.version)}
            >
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full"
                style={{ backgroundColor: color + "30" }}
              >
                <Icon
                  size={16}
                  style={{ color: "color-mix(in srgb, " + color + " 54%,var(--foreground))" }}
                />
              </span>
              <span className="grid min-w-0 gap-1">
                <span className="truncate text-[13px] font-medium" title={c.message}>
                  {c.message}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span
                    className={
                      "rounded px-1 font-mono " +
                      (c.version === selected ? "bg-primary/10 text-primary" : "bg-muted")
                    }
                  >
                    v{c.version}
                  </span>
                  <span className="truncate" title={c.branch}>
                    {c.branch}
                  </span>
                  ·
                  <time
                    className="shrink-0"
                    dateTime={c.at}
                    title={new Date(c.at).toLocaleString()}
                  >
                    {new Date(c.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </time>
                </span>
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={"Audit v" + c.version}
              title="View commit audit"
              onClick={() => audit(c.version)}
            >
              <ChevronRight size={15} />
            </Button>
          </li>
        );
      })}
    </ol>
  );
}

export function FlagVersions({
  namespace,
  open,
}: {
  namespace: string;
  open: (namespace: string) => void;
}) {
  const { request, setNotice } = useConsole();
  const { sessionId } = useSession();
  const cache = useQueryClient();
  const root = ["flag-versions", sessionId, namespace];
  const call = (action: string, data: unknown, signal: AbortSignal) =>
    request("services/" + namespace + "/flags/" + action, "POST", data, undefined, signal);
  const [branch, setBranch] = useState("main");
  const [detached, inspect] = useState<number>();
  const [offset, page] = useState(0);
  const [filter, setFilter] = useState("");
  const [name, setName] = useState("");
  const [before, setBefore] = useState<number>();
  const [search, showSearch] = useState(false);
  const [dialog, setDialog] = useState<FlagDialog>();
  const historyPanel = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();
  const heads = useQuery<FlagHead[]>({
    queryKey: [...root, "branches"],
    queryFn: ({ signal }) => call("branches", {}, signal),
  });
  const branches = useMemo(
    () =>
      heads.data
        ?.slice()
        .sort((a, b) =>
          a.branch === "main" ? -1 : b.branch === "main" ? 1 : a.branch.localeCompare(b.branch),
        ),
    [heads.data],
  );
  const head = branches?.find((h) => h.branch === branch)?.version;
  const main = branches?.find((h) => h.branch === "main")?.version;
  const version = detached ?? head;
  const snapshot = detached !== undefined;
  const checkout = useQuery<FlagPage<Flag>>({
    queryKey: [...root, "checkout", version, offset],
    enabled: version !== undefined,
    queryFn: ({ signal }) => call("checkout", { ref: version, offset }, signal),
    staleTime: Infinity,
  });
  const history = (flag?: string, cursor?: number) => ({
    queryKey: [...root, "history", flag, cursor],
    queryFn: ({
      signal,
    }: {
      signal: AbortSignal;
    }): Promise<{ items: FlagCommit[]; before: number | null }> =>
      call("history", { name: flag, before: cursor }, signal),
  });
  const latest = useQuery(history());
  const oldest = latest.data?.items.at(-1)?.version;
  const older = version !== undefined && oldest !== undefined && version < oldest;
  const archive = useQuery({
    ...history(undefined, older ? version + 6 : undefined),
    enabled: older,
    staleTime: Infinity,
  });
  const log = useQuery(history(name || undefined, before));
  const error = heads.error ?? checkout.error ?? latest.error ?? archive.error ?? log.error;
  const select = (target: string, revision?: number) => {
    setBranch(target);
    inspect(revision);
    page(0);
  };
  const view = (v: number) => select(branch, v);
  function launch(intent: Intent, v = version) {
    if (v === undefined || main === undefined || head === undefined) return;
    lastFocus.current = document.activeElement as HTMLElement;
    setDialog({ ...intent, version: v, branch, head, main });
  }
  const close = useCallback(() => {
    setDialog(undefined);
    requestAnimationFrame(() => lastFocus.current?.focus({ preventScroll: true }));
  }, []);
  const audit = (v: number) => launch({ kind: "audit" }, v);
  const refresh = () =>
    cache.invalidateQueries({
      queryKey: root,
      predicate: ({ queryKey }) => queryKey[3] === "history" || queryKey[3] === "branches",
    });
  const done = async (result: FlagHead) => {
    await refresh();
    setBefore(undefined);
    setName("");
    setFilter("");
    showSearch(false);
    select(result.branch);
    close();
    setNotice(result.branch + " · v" + result.version);
  };
  const ready = version !== undefined && main !== undefined && head !== undefined;
  const commitHistory = log.data;
  const ops = (f: Flag) => (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button
        size="icon"
        variant="ghost"
        title="Test a user"
        aria-label={"Test " + f.name}
        onClick={() => launch({ kind: "preview", flag: f })}
      >
        <FlaskConical size={15} />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Flag history"
        aria-label={"History for " + f.name}
        onClick={() => {
          setFilter(f.name);
          setName(f.name);
          showSearch(true);
          historyPanel.current?.scrollIntoView({
            block: "nearest",
            behavior: reduced ? "instant" : "smooth",
          });
          setBefore(undefined);
        }}
      >
        <History size={15} />
      </Button>
      {!snapshot && (
        <Button
          size="icon"
          variant="ghost"
          className="hover:text-destructive"
          title="Remove flag"
          aria-label={"Remove " + f.name}
          onClick={() => launch({ kind: "remove", flag: f })}
        >
          <Trash2 size={15} />
        </Button>
      )}
    </div>
  );
  return (
    <div className="@container grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-semibold tracking-tight">Feature flags</h1>
          <Button
            size="sm"
            variant="outline"
            aria-label={"Switch namespace · " + namespace}
            onClick={() => launch({ kind: "namespace" })}
            className="max-w-52 bg-card"
          >
            <Box size={14} className="shrink-0 text-muted-foreground" />
            <span className="truncate">{namespace}</span>
            <ChevronDown size={13} className="shrink-0" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="bg-card"
            disabled={!ready}
            onClick={() => launch({ kind: "branch" })}
          >
            <GitBranch size={16} />
            New branch
          </Button>
          {!snapshot && (
            <Button disabled={!ready} onClick={() => launch({ kind: "editor" })}>
              <Plus size={16} />
              New flag
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"
        >
          {error.message}
          <Button
            variant="outline"
            size="sm"
            onClick={() => cache.invalidateQueries({ queryKey: root })}
          >
            Retry
          </Button>
        </div>
      )}
      {!ready || !branches || !latest.data ? (
        !error && (
          <div
            role="status"
            className="grid min-h-56 place-items-center rounded-2xl bg-muted text-sm"
          >
            Opening flag history…
          </div>
        )
      ) : (
        <>
          <BranchGraph
            commits={older && archive.data ? archive.data.items : latest.data.items}
            newest={latest.data.items[0]?.version}
            heads={branches}
            branch={branch}
            version={version}
            select={select}
            checkout={view}
            audit={audit}
          />
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <label className="relative inline-flex min-w-0 max-w-full items-center">
                <GitBranch size={15} className="pointer-events-none absolute left-3.5" />
                <select
                  aria-label="Flag branch"
                  className="h-9 max-w-56 cursor-pointer appearance-none truncate rounded-full border bg-card pr-9 pl-9 text-sm font-medium outline-ring"
                  value={branch}
                  onChange={(e) => select(e.target.value)}
                >
                  {branches.map((h) => (
                    <option key={h.branch} value={h.branch}>
                      {h.branch} · v{h.version}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute right-3.5" />
              </label>
              <span
                className={
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium " +
                  (snapshot
                    ? "bg-amber-500/10 text-amber-800 dark:text-amber-200"
                    : branch === "main"
                      ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                      : "bg-violet-500/10 text-violet-700 dark:text-violet-300")
                }
              >
                <span className="size-1.5 rounded-full bg-current" />
                {snapshot ? "Snapshot · v" + version : branch === "main" ? "Live" : "Draft"}
              </span>
              {snapshot ? (
                <Button size="sm" variant="outline" onClick={() => select(branch)}>
                  Back to branch
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  title="Refresh flag history"
                  aria-label="Refresh flag history"
                  onClick={refresh}
                >
                  <RefreshCw
                    size={14}
                    className={heads.isFetching ? "motion-safe:animate-spin" : ""}
                  />
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {(version !== main || snapshot) && (
                <Button size="sm" variant="outline" onClick={() => launch({ kind: "compare" })}>
                  <GitCompareArrows size={15} />
                  Compare with main
                </Button>
              )}
              {snapshot && version !== head && (
                <Button size="sm" onClick={() => launch({ kind: "restore" })}>
                  <RotateCcw size={14} />
                  Restore to {branch}
                </Button>
              )}
              {!snapshot && branch !== "main" && (
                <Button size="sm" onClick={() => launch({ kind: "merge" })}>
                  <GitMerge size={15} />
                  Merge into main
                </Button>
              )}
              {!snapshot && branch === "main" && (
                <span className="text-xs text-muted-foreground">
                  Live evaluations use <strong className="font-medium text-foreground">main</strong>
                </span>
              )}
            </div>
          </div>
          <div className="grid min-w-0 items-start gap-5 @min-[910px]:grid-cols-[minmax(0,1.9fr)_minmax(300px,1fr)]">
            <Card className="@container min-w-0 gap-0 overflow-hidden rounded-[20px] bg-card py-0">
              <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                  <FlagIcon size={16} className="text-primary" />
                  Flags{" "}
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums">
                    {checkout.data?.total ?? "…"}
                  </span>
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Layers size={13} />
                  Version {version}
                </span>
              </div>
              {checkout.data?.total !== 0 && (
                <div className="hidden grid-cols-[minmax(0,1fr)_112px_64px_100px] gap-3 border-b bg-muted/40 px-5 py-2.5 text-xs font-medium text-muted-foreground @xl:grid @2xl:grid-cols-[minmax(0,1fr)_158px_64px_100px]">
                  <span>Feature</span>
                  <span>Rollout</span>
                  <span>Status</span>
                  <span className="text-center">Actions</span>
                </div>
              )}
              {checkout.isPending && (
                <div role="status" className="p-6">
                  <LoaderCircle className="motion-safe:animate-spin" size={18} />
                </div>
              )}
              {checkout.data?.total === 0 && (
                <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                  <span className="grid size-14 -rotate-6 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <FlagIcon size={25} />
                  </span>
                  <strong className="text-base">
                    {snapshot ? "No flags in this snapshot" : "Create your first flag"}
                  </strong>
                  <p className="max-w-72 text-sm text-muted-foreground">
                    {snapshot
                      ? "Select another revision on the graph."
                      : "Choose a rollout percentage and invite a group of early access users."}
                  </p>
                  {!snapshot && (
                    <Button size="sm" onClick={() => launch({ kind: "editor" })}>
                      <Plus size={14} />
                      Create flag
                    </Button>
                  )}
                </div>
              )}
              {checkout.data?.items.map((f, i) => (
                <motion.div
                  key={version + ":" + f.name}
                  initial={reduced ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: reduced ? 0 : i * 0.025 }}
                  className="group grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b px-5 py-3.5 transition-colors last:border-b-0 hover:bg-muted/30 @xl:grid-cols-[minmax(0,1fr)_112px_64px_100px] @xl:gap-3 @2xl:grid-cols-[minmax(0,1fr)_158px_64px_100px]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={
                        "hidden size-9 shrink-0 place-items-center rounded-[11px] @md:grid " +
                        (!f.enabled
                          ? "bg-muted text-muted-foreground"
                          : f.percent === 100
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-300"
                            : "bg-primary/10 text-primary")
                      }
                    >
                      <FlagIcon size={16} fill="currentColor" fillOpacity={0.16} />
                    </span>
                    <div className="grid min-w-0 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          launch(
                            snapshot ? { kind: "preview", flag: f } : { kind: "editor", flag: f },
                          )
                        }
                        aria-label={(snapshot ? "Preview " : "Edit ") + f.name}
                        title={f.name}
                        className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left text-[13px] font-semibold hover:text-primary"
                      >
                        <span className="truncate">{f.name}</span>
                        {!snapshot && (
                          <Pencil size={12} className="shrink-0 opacity-0 group-hover:opacity-70" />
                        )}
                      </button>
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Users size={12} />
                        {f.users.length ? f.users.length + " early access" : "No early access"}
                      </span>
                    </div>
                  </div>
                  <div className="row-start-2 @xl:row-start-auto">
                    <Rollout flag={f} />
                  </div>
                  <div className="col-start-2 row-start-1 @xl:col-start-auto @xl:row-start-auto">
                    {snapshot ? (
                      <span className="text-xs">{f.enabled ? "Enabled" : "Disabled"}</span>
                    ) : (
                      <Switch
                        ariaLabel={"Change status of " + f.name}
                        className="origin-left scale-[.84]"
                        checked={f.enabled}
                        onCheckedChange={() => launch({ kind: "editor", flag: f, toggle: true })}
                      />
                    )}
                  </div>
                  {ops(f)}
                </motion.div>
              ))}
              {checkout.data && <FlagPager offset={offset} next={checkout.data.next} move={page} />}
            </Card>
            <Card className="min-w-0 gap-0 overflow-hidden rounded-[20px] bg-card py-0">
              <div
                ref={historyPanel}
                className="flex items-center justify-between gap-2 border-b px-5 py-3"
              >
                <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                  <Clock3 size={16} className="text-primary" />
                  Commit history
                </h2>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={search ? "Clear history filter" : "Filter history"}
                  onClick={() => {
                    setName("");
                    setFilter("");
                    setBefore(undefined);
                    showSearch(!search);
                  }}
                >
                  {search ? <X size={15} /> : <Search size={16} />}
                </Button>
              </div>
              {search && (
                <form
                  className="flex items-center gap-2 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setName(filter);
                    setBefore(undefined);
                  }}
                >
                  <Input
                    aria-label="Filter by flag name"
                    placeholder="Exact flag name"
                    value={filter}
                    onChange={setFilter}
                  />
                  <Button size="sm" type="submit">
                    Filter
                  </Button>
                </form>
              )}
              <div className="max-h-[424px] overflow-auto">
                {commitHistory && (
                  <CommitList
                    rows={commitHistory.items}
                    heads={branches}
                    selected={version}
                    checkout={view}
                    audit={audit}
                  />
                )}
                {log.isPending && (
                  <p role="status" className="p-4 text-sm">
                    Loading commits…
                  </p>
                )}
                {commitHistory?.items.length === 0 && (
                  <p className="p-4 text-sm">No matching commits.</p>
                )}
              </div>
              {(before != null || commitHistory?.before != null) && (
                <div className="flex flex-wrap justify-between border-t p-3">
                  {before != null && (
                    <Button variant="ghost" size="sm" onClick={() => setBefore(undefined)}>
                      Latest
                    </Button>
                  )}
                  {commitHistory?.before != null && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setBefore(commitHistory.before!)}
                    >
                      Older commits
                    </Button>
                  )}
                </div>
              )}
            </Card>
          </div>
          {dialog && (
            <FlagWorkflow
              dialog={dialog}
              namespace={namespace}
              close={close}
              open={open}
              done={done}
            />
          )}
        </>
      )}
    </div>
  );
}
