import { useCallback, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Box,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  History,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Button } from "./motion/button/base";
import { Input } from "./motion/input";
import { Switch } from "./motion/switch";
import { CenterMorphModal, CenterMorphModalContent } from "./motion/center-morph-modal";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";
import type { Flag, FlagHead, FlagDelta, FlagCommit } from "../../../../packages/flags/src";

export type Intent =
  | { kind: "namespace" | "branch" | "merge" | "restore" | "compare" | "audit" }
  | { kind: "preview" | "remove"; flag: Flag }
  | { kind: "editor"; flag?: Flag; toggle?: boolean };
export type FlagDialog = Intent & { version: number; branch: string; main: number; head: number };
export type FlagPage<T> = { items: T[]; next: number | null; total: number };

export function FlagPager({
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
    <div className="flex items-center justify-between gap-2 border-t px-4 py-3">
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

function FieldChanges({ data }: { data: FlagPage<FlagDelta> & Partial<FlagCommit> }) {
  return (
    <div className="grid min-w-0 gap-3">
      {data.at && (
        <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
          <strong className="block break-words text-sm text-foreground">{data.message}</strong>
          <p className="break-all">
            {data.branch} · {data.via?.toUpperCase()} · {new Date(data.at).toLocaleString()}
          </p>
          {data.actor && <p className="break-all">Key · {data.actor}</p>}
          {data.operator && <p className="break-all">SSO · {data.operator}</p>}
          {data.parent != null && (
            <p>
              Parent v{data.parent}
              {data.mergedFrom != null && " · merged v" + data.mergedFrom}
              {data.restoredFrom != null && " · restored v" + data.restoredFrom}
            </p>
          )}
        </div>
      )}
      {data.total === 0 && (
        <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
          No field changes.
        </p>
      )}
      {data.items.map((row) => (
        <div key={row.name} className="grid min-w-0 gap-2 rounded-xl border p-3">
          <div className="flex items-center justify-between gap-2">
            <strong className="break-all text-sm">{row.name}</strong>
            <span className="rounded-full bg-muted px-2 py-1 text-xs capitalize">{row.action}</span>
          </div>
          {row.fields.map((f) => (
            <div
              key={f.field}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 text-xs"
            >
              <span className="col-span-3 font-medium text-muted-foreground">{f.field}</span>
              <del className="max-h-24 overflow-auto break-all rounded-lg bg-rose-500/10 p-2 font-mono text-rose-800 no-underline dark:text-rose-200">
                <span className="sr-only">Before </span>
                {JSON.stringify(f.before)}
              </del>
              <ArrowRight size={14} className="text-muted-foreground" />
              <ins className="max-h-24 overflow-auto break-all rounded-lg bg-emerald-500/10 p-2 font-mono text-emerald-800 no-underline dark:text-emerald-200">
                <span className="sr-only">After </span>
                {JSON.stringify(f.after)}
              </ins>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function FlagWorkflow({
  dialog: d,
  namespace,
  close,
  open,
  done,
}: {
  dialog: FlagDialog;
  namespace: string;
  close: () => void;
  open: (namespace: string) => void;
  done: (result: FlagHead) => Promise<void>;
}) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const call = (action: string, data: unknown, signal?: AbortSignal) =>
    request("services/" + namespace + "/flags/" + action, "POST", data, undefined, signal);
  const { kind, version, branch, head, main } = d;
  const flag = "flag" in d ? d.flag : undefined;
  const [name, setName] = useState(kind === "namespace" ? namespace : (flag?.name ?? ""));
  const [enabled, toggle] = useState(
    d.kind === "editor" && d.toggle ? !flag?.enabled : (flag?.enabled ?? false),
  );
  const [percent, rollout] = useState(flag?.percent ?? 0);
  const [users, setUsers] = useState(flag?.users.join("\n") ?? "");
  const [message, setMessage] = useState(
    kind === "restore"
      ? "Restore v" + version
      : kind === "merge"
        ? "Merge " + branch + " into main"
        : kind === "remove"
          ? "Remove " + flag?.name
          : "",
  );
  const [user, setUser] = useState("");
  const userIds = users.split("\n").filter(Boolean);
  const [offset, page] = useState(0);
  const deleting = kind === "remove";
  const compare = kind === "compare" || kind === "restore" || kind === "merge";
  const from = kind === "restore" ? head : main;
  const diff = useQuery<FlagPage<FlagDelta> & Partial<FlagCommit>>({
    queryKey: [
      "flag-versions",
      sessionId,
      namespace,
      compare ? "diff" : "audit",
      version,
      from,
      offset,
    ],
    enabled: compare || kind === "audit",
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      compare
        ? call("diff", { from, to: version, offset }, signal)
        : call("audit", { version, offset }, signal),
  });
  const audit = kind === "audit" || kind === "compare";
  const mutation = useMutation({
    mutationFn: async () => {
      if (kind === "preview") return call("preview", { version, name, user });
      if (kind === "branch")
        return call("branch", {
          branch: name.trim(),
          from: version,
          message: "Fork " + name.trim() + " from v" + version,
        });
      if (kind === "restore")
        return call("restore", { branch, expectedVersion: head, from: version, message });
      if (kind === "merge")
        return call("merge", {
          branch: "main",
          expectedVersion: main,
          source: branch,
          sourceVersion: version,
          message,
        });
      return call("commit", {
        branch,
        expectedVersion: version,
        message,
        createOnly: !flag,
        changes: [deleting ? { name, remove: true } : { name, enabled, percent, users: userIds }],
      });
    },
    onSuccess: async (result) => {
      if (kind !== "preview") await done(result);
    },
  });
  const pending = mutation.isPending;
  const handleOpenChange = useCallback(
    (v: boolean) => {
      if (!v && !pending) close();
    },
    [pending, close],
  );
  const error = mutation.error ?? diff.error;
  const titles = {
    namespace: "Switch namespace",
    editor: flag ? "Edit flag" : "New flag",
    branch: "New branch",
    merge: "Merge into main",
    restore: "Restore snapshot",
    compare: "Compare versions",
    audit: "Commit audit",
    preview: "Test a user",
    remove: "Remove flag",
  };
  const Icon = {
    namespace: Box,
    branch: GitBranch,
    merge: GitMerge,
    restore: RotateCcw,
    audit: History,
    compare: GitCommitHorizontal,
    editor: GitCommitHorizontal,
    preview: FlaskConical,
    remove: Trash2,
  }[kind];
  const invalid =
    kind === "namespace"
      ? !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name) || namespace === name
      : kind === "branch"
        ? !name.trim()
        : kind === "preview"
          ? !user
          : !message.trim() ||
            (kind === "editor" && (!name || userIds.length > 500)) ||
            (compare && !diff.data);
  const submit =
    kind === "namespace"
      ? "Open namespace"
      : kind === "branch"
        ? "Create branch"
        : kind === "preview"
          ? "Evaluate"
          : kind === "merge"
            ? "Merge into main"
            : kind === "restore"
              ? "Restore to " + branch
              : deleting
                ? "Remove flag"
                : "Commit to " + branch;
  return (
    <CenterMorphModal open onOpenChange={handleOpenChange}>
      <CenterMorphModalContent
        ariaLabel={titles[kind]}
        dismissible={!pending}
        showCloseButton={!pending}
        className="max-w-[32rem] rounded-3xl bg-card"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending && !audit && !invalid) {
              if (kind === "namespace") open(name);
              else mutation.mutate();
            }
          }}
        >
          <div className="flex items-center gap-3 border-b px-6 py-5 pr-14">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Icon size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight">{titles[kind]}</h2>
              <p className="truncate text-xs text-muted-foreground">
                {namespace} ·{" "}
                {compare
                  ? "v" + from + " → v" + version
                  : kind === "branch" || audit || kind === "preview"
                    ? "v" + version
                    : branch + " · v" + version}
              </p>
            </div>
          </div>
          <div className="grid max-h-[calc(100dvh-14rem)] min-w-0 gap-4 overflow-auto px-6 py-5">
            {kind === "namespace" && (
              <Input label="Flag namespace" value={name} onChange={setName} />
            )}
            {kind === "branch" && (
              <>
                <Input
                  label={"Branch from v" + version}
                  placeholder="release/next"
                  value={name}
                  onChange={setName}
                />
                <p className="text-xs text-muted-foreground">
                  The new branch opens with this snapshot. Live evaluations stay on main.
                </p>
              </>
            )}
            {kind === "preview" && (
              <>
                <p className="break-all text-sm">
                  Test <strong>{name}</strong> against the saved configuration at v{version}.
                </p>
                <Input
                  label="User ID"
                  value={user}
                  onChange={(v) => {
                    mutation.reset();
                    setUser(v);
                  }}
                  disabled={pending}
                />
                {mutation.isSuccess && (
                  <p role="status" className="rounded-xl bg-muted p-4 text-sm">
                    Flag is <strong>{mutation.data.enabled ? "enabled" : "disabled"}</strong> for
                    this user.
                  </p>
                )}
              </>
            )}
            {kind === "remove" && (
              <p className="break-words text-sm">
                Remove <strong>{name}</strong> from {branch}? This creates a new revision. Earlier
                snapshots remain available.
              </p>
            )}
            {kind === "editor" && (
              <>
                <Input
                  label="Flag name"
                  value={name}
                  disabled={pending || !!flag}
                  placeholder="express-checkout"
                  onChange={setName}
                />
                <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3">
                  <div>
                    <p className="text-sm font-medium">{enabled ? "Enabled" : "Disabled"}</p>
                    <p className="text-xs text-muted-foreground">
                      {enabled ? "Includes early access users." : "All users receive false."}
                    </p>
                  </div>
                  <Switch
                    ariaLabel="Enabled"
                    checked={enabled}
                    onCheckedChange={toggle}
                    disabled={pending}
                  />
                </div>
                <div className="grid grid-cols-[1fr_auto] items-center gap-4 rounded-xl border p-4">
                  <div className="min-w-0">
                    <label className="text-sm font-medium">
                      Rollout <span className="float-right font-mono text-primary">{percent}%</span>
                      <input
                        aria-label="Rollout (%)"
                        className="mt-4 block w-full cursor-pointer accent-primary"
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        value={percent}
                        onChange={(e) => rollout(e.target.valueAsNumber)}
                        disabled={pending}
                      />
                    </label>
                    <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                      {[0, 25, 50, 75, 100].map((n) => (
                        <button
                          type="button"
                          className="cursor-pointer rounded px-1 hover:bg-muted"
                          disabled={pending}
                          key={n}
                          onClick={() => rollout(n)}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-10 gap-[3px]" aria-hidden>
                    {Array.from({ length: 100 }, (_, i) => (
                      <span
                        key={i}
                        className={
                          "size-1.5 rounded-[2px] motion-safe:transition-colors " +
                          (i < percent
                            ? enabled
                              ? "bg-primary"
                              : "bg-muted-foreground/60"
                            : "bg-muted")
                        }
                      />
                    ))}
                  </div>
                </div>
                <label className="grid gap-1.5 text-sm">
                  Early access user IDs
                  <textarea
                    placeholder="One user ID per line"
                    maxLength={64500}
                    className="min-h-16 rounded-xl border bg-background p-3 font-mono text-xs focus-visible:outline-ring"
                    value={users}
                    onChange={(e) => setUsers(e.target.value)}
                    disabled={pending}
                  />
                  <span className="text-xs text-muted-foreground">
                    {userIds.length} / 500 users
                  </span>
                </label>
              </>
            )}
            {kind === "merge" && (
              <p className="break-words text-sm">
                Compare{" "}
                <strong>
                  {branch} v{version}
                </strong>{" "}
                with <strong>main v{main}</strong>. Independent edits will be combined. Conflicts
                stop the merge.
              </p>
            )}
            {kind === "restore" && (
              <p className="break-words text-sm">
                Replace all flags on{" "}
                <strong>
                  {branch} v{head}
                </strong>{" "}
                with snapshot <strong>v{version}</strong> in a new commit.
              </p>
            )}
            {(audit || compare) &&
              (diff.data ? (
                <>
                  <FieldChanges data={diff.data} />
                  <FlagPager offset={offset} next={diff.data.next} move={page} />
                </>
              ) : diff.isPending ? (
                <p role="status">Reading changes…</p>
              ) : null)}
            {["editor", "merge", "restore", "remove"].includes(kind) && (
              <Input
                label="Commit message"
                maxLength={256}
                placeholder="What changed and why?"
                disabled={pending}
                value={message}
                onChange={setMessage}
              />
            )}
          </div>
          {error && (
            <p role="alert" className="px-6 pb-3 text-sm text-destructive">
              {error.message}
            </p>
          )}
          <footer className="flex flex-wrap justify-end gap-2 border-t px-6 py-4">
            <Button type="button" variant="outline" onClick={close} disabled={pending}>
              {audit ? "Done" : "Cancel"}
            </Button>
            {!audit && (
              <Button
                type="submit"
                className={
                  "max-w-full " +
                  (deleting ? "bg-destructive text-white hover:bg-destructive/90" : "")
                }
                disabled={pending || invalid}
              >
                <span className="truncate">{pending ? "Working…" : submit}</span>
              </Button>
            )}
          </footer>
        </form>
      </CenterMorphModalContent>
    </CenterMorphModal>
  );
}
