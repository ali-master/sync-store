import { JsonEditor } from "@/components/json";
import { QueueFailures } from "@/components/queue-failures";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/motion/button/base";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/motion/card";
import { Input } from "@/components/motion/input";
import { textareaClass } from "@/components/inspector/sheet";
import { AdminRequestError } from "@/lib/admin-api";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";

type Kind = "kv" | "durable-objects" | "queues";
type Scope = { tenantId: string; projectId: string; namespace: string };
type Access = {
  tenantId: string | null;
  projectId: string;
  canRead: boolean;
  canPut: boolean;
  canDelete: boolean;
  canSelectTenant: boolean;
  canSelectProject: boolean;
};
type Item = { exists: boolean; value: unknown; version?: number; expiresAt?: string | null };
type List = {
  keys?: { key: string; expiresAt: string | null }[];
  items?: { id: string; version: number; updatedAt: string }[];
  nextCursor: string | null;
};
const messageClass = "text-sm text-destructive";
const objectIdPattern = "[a-zA-Z0-9][a-zA-Z0-9._\\-]{0,127}";
const namespacePattern = "[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,63}";

function apiPath(kind: Kind, scope: Scope, id?: string, params: Record<string, string> = {}) {
  const collection = kind === "queues" ? "failed" : kind === "kv" ? "keys" : "objects";
  const path = [kind, encodeURIComponent(scope.namespace), collection];
  if (id !== undefined) path.push(encodeURIComponent(id));
  const query = new URLSearchParams({ projectId: scope.projectId, ...params });
  if (scope.tenantId) query.set("tenantId", scope.tenantId);
  return path.join("/") + "?" + query;
}

export function ServerStoragePage({ kind }: { kind: Kind }) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const access = useQuery<Access>({
    queryKey: ["console", sessionId, "server-storage", "access"],
    queryFn: ({ signal }) => request("server-storage/access", "GET", undefined, undefined, signal),
  });
  if (access.error)
    return (
      <p role="alert" className={messageClass}>
        {access.error.message}
      </p>
    );
  if (!access.data) return <p role="status">Loading storage permissions…</p>;
  if (!access.data.canRead)
    return <p role="status">This credential requires read access to browse storage.</p>;
  return <NamespaceSelector kind={kind} access={access.data} />;
}

function NamespaceSelector({ kind, access }: { kind: Kind; access: Access }) {
  const initial = {
    tenantId: access.tenantId ?? "",
    projectId: access.projectId,
    namespace: "default",
  };
  const [scope, setScope] = useState(initial);
  const { busy } = useConsole();
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle as="h2">Namespace</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              setScope({
                tenantId: access.canSelectTenant
                  ? String(fields.get("tenant") || "").trim()
                  : initial.tenantId,
                projectId: access.canSelectProject
                  ? String(fields.get("project") || "default").trim()
                  : initial.projectId,
                namespace: String(fields.get("namespace")),
              });
            }}
          >
            <Input
              name="tenant"
              label="Tenant"
              defaultValue={initial.tenantId}
              placeholder="Default installation"
              disabled={!access.canSelectTenant || busy}
            />
            <Input
              name="project"
              label="Project"
              defaultValue={initial.projectId}
              required
              disabled={!access.canSelectProject || busy}
            />
            <Input
              name="namespace"
              label="Namespace"
              defaultValue={initial.namespace}
              required
              pattern={kind === "kv" ? namespacePattern : objectIdPattern}
              disabled={busy}
            />
            <Button type="submit" variant="outline" disabled={busy}>
              Browse namespace
            </Button>
          </form>
        </CardContent>
      </Card>
      {kind === "queues" ? (
        <QueueFailures path={apiPath(kind, scope)} />
      ) : (
        <NamespaceBrowser
          key={JSON.stringify([kind, scope])}
          kind={kind}
          scope={scope}
          access={access}
        />
      )}
    </div>
  );
}

function NamespaceBrowser({ kind, scope, access }: { kind: Kind; scope: Scope; access: Access }) {
  const { sessionId } = useSession();
  const { request, busy } = useConsole();
  const kv = kind === "kv";
  const [prefix, setPrefix] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [inputError, setInputError] = useState("");
  const cursor = cursors.at(-1);
  const query = useQuery<List>({
    queryKey: ["console", sessionId, kind, scope, "list", prefix, cursor],
    queryFn: ({ signal }) =>
      request(
        apiPath(kind, scope, undefined, {
          ...(kv && prefix ? { prefix } : {}),
          ...(cursor ? { [kv ? "cursor" : "after"]: cursor } : {}),
          limit: "50",
        }),
        "GET",
        undefined,
        undefined,
        signal,
      ),
  });
  const rows = kv
    ? query.data?.keys?.map((row) => ({
        id: row.key,
        detail: row.expiresAt ? new Date(row.expiresAt).toLocaleString() : "Permanent",
      }))
    : query.data?.items?.map((row) => ({ id: row.id, detail: String(row.version) }));
  const label = kv ? "Key" : "Object ID";
  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle as="h2">
            {kv ? "Keys" : "Objects"} in {scope.namespace}
          </CardTitle>
          <CardDescription>
            {scope.tenantId || "Default tenant"} / {scope.projectId}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {kv && (
            <form
              className="flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setCursors([]);
                setPrefix(String(new FormData(event.currentTarget).get("prefix") || ""));
              }}
            >
              <Input name="prefix" label="Key prefix" className="flex-1" placeholder="All keys" />
              <Button type="submit" variant="outline">
                Filter
              </Button>
            </form>
          )}
          {query.isPending ? (
            <p role="status">Loading…</p>
          ) : query.error ? (
            <p role="alert" className={messageClass}>
              {query.error.message}
            </p>
          ) : rows?.length ? (
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">{label}</th>
                  <th>{kv ? "Expiry" : "Version"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="pr-3">
                      <button
                        type="button"
                        className="break-all py-2 text-left font-mono text-primary hover:underline"
                        disabled={busy}
                        onClick={() => setSelected(row.id)}
                      >
                        {row.id}
                      </button>
                    </td>
                    <td>{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">
              No matching {kv ? "keys" : "objects"}.
            </p>
          )}
          {(cursors.length > 0 || query.data?.nextCursor) && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={!cursors.length || query.isFetching}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                <ChevronLeft />
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={!query.data?.nextCursor || query.isFetching}
                onClick={() => {
                  if (query.data?.nextCursor) setCursors([...cursors, query.data.nextCursor]);
                }}
              >
                Next
                <ChevronRight />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle as="h2">{kv ? "Key value" : "Object state"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const id = String(new FormData(event.currentTarget).get("id"));
              if (
                kv &&
                (id === "." ||
                  id === ".." ||
                  /[\p{Cc}\p{Cs}]/u.test(id) ||
                  new TextEncoder().encode(id).length > 128)
              ) {
                setInputError(
                  "Use a valid Unicode key of up to 128 UTF-8 bytes. Control characters, . and .. are unavailable.",
                );
                return;
              }
              setInputError("");
              setSelected(id);
            }}
          >
            <Input
              label={label}
              name="id"
              key={selected}
              defaultValue={selected ?? ""}
              className="flex-1"
              required
              pattern={kv ? undefined : objectIdPattern}
            />
            <Button type="submit" variant="outline" disabled={busy}>
              Open
            </Button>
          </form>
          {inputError && (
            <p role="alert" className={messageClass}>
              {inputError}
            </p>
          )}
          {selected !== null && (
            <Entry key={selected} kind={kind} scope={scope} id={selected} access={access} />
          )}
          {selected === null && (
            <p className="text-sm text-muted-foreground">
              {access.canPut
                ? "Select an entry or enter a new name to create one."
                : "Select an entry to read its value."}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Entry({
  kind,
  scope,
  id,
  access,
}: {
  kind: Kind;
  scope: Scope;
  id: string;
  access: Access;
}) {
  const { request } = useConsole();
  const { sessionId } = useSession();
  const [generation, setGeneration] = useState(0);
  const path = apiPath(kind, scope, id);
  const query = useQuery<Item>({
    queryKey: ["console", sessionId, kind, scope, "entry", id],
    queryFn: async ({ signal }) => {
      try {
        const data = await request(path, "GET", undefined, undefined, signal);
        return kind === "kv" ? { ...data, exists: true } : data;
      } catch (error) {
        if (kind === "kv" && error instanceof AdminRequestError && error.status === 404) {
          return { exists: false, value: null };
        }
        throw error;
      }
    },
    staleTime: 0,
  });
  if (query.isPending) return <p role="status">Loading value…</p>;
  if (query.error || !query.data)
    return (
      <p role="alert" className={messageClass}>
        {query.error?.message || "Entry unavailable."}
      </p>
    );
  async function reload() {
    await query.refetch({ throwOnError: true });
    setGeneration((value) => value + 1);
  }
  return (
    <EntryEditor
      key={generation}
      initial={query.data}
      path={path}
      kind={kind}
      id={id}
      access={access}
      reload={reload}
    />
  );
}

function EntryEditor({
  initial,
  path,
  kind,
  id,
  access,
  reload,
}: {
  initial: Item;
  path: string;
  kind: Kind;
  id: string;
  access: Access;
  reload: () => Promise<void>;
}) {
  const { busy, run, request, setConfirm, setNotice } = useConsole();
  // Preserve the revision that produced the draft, even when another query refreshes this record.
  const [base] = useState(initial);
  const [text, setText] = useState(() =>
    base.exists ? JSON.stringify(base.value, null, 2) : "{}",
  );
  const [originalTtl] = useState(() =>
    base.expiresAt
      ? String(Math.max(1, Math.ceil((Date.parse(base.expiresAt) - Date.now()) / 1000)))
      : "",
  );
  const [ttl, setTtl] = useState(originalTtl);
  const [conflict, setConflict] = useState(false);
  const kv = kind === "kv";
  async function change(method: "PUT" | "DELETE") {
    let target = path;
    let body;
    if (method === "PUT") {
      let value;
      try {
        value = JSON.parse(text, (_key, parsed: unknown) => {
          if (typeof parsed === "number" && !Number.isFinite(parsed)) {
            throw new RangeError("Number exceeds JSON numeric range");
          }
          return parsed;
        });
      } catch {
        throw new Error("Enter valid JSON with finite numbers before saving.");
      }
      if (kv) {
        const seconds =
          ttl && ttl === originalTtl && base.expiresAt
            ? Math.ceil((Date.parse(base.expiresAt) - Date.now()) / 1000)
            : Number(ttl);
        if (ttl && (!Number.isInteger(seconds) || seconds < 1 || seconds > 31536000))
          throw new Error(
            "Expiry must be between 1 and 31,536,000 seconds. Reload an expired key before editing.",
          );
        body = { value, ...(ttl ? { ttlSeconds: seconds } : {}) };
      } else body = { value, expectedVersion: base.version };
    } else if (!kv) target += "&expectedVersion=" + base.version;
    try {
      await request(target, method, body);
    } catch (error) {
      if (!kv && error instanceof AdminRequestError && error.status === 409) {
        setConflict(true);
        return;
      }
      throw error;
    }
    await reload();
    setNotice(method === "PUT" ? "Value saved." : "Entry deleted.");
  }
  return (
    <form
      className="space-y-3 border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => change("PUT"));
      }}
    >
      <p className="break-all text-sm font-medium">
        {id}
        <span className="ml-2 text-xs text-muted-foreground">
          {base.exists ? "Stored" : "Missing"}
          {!kv && ` · Version ${base.version}`}
        </span>
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-medium">JSON value</span>
        <JsonEditor
          className={textareaClass + " min-h-40 font-mono"}
          value={text}
          readOnly={!access.canPut}
          disabled={busy}
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {kv && (
        <Input
          label="Expiry in seconds"
          type="number"
          value={ttl}
          onChange={setTtl}
          placeholder="Permanent"
          min={1}
          max={31536000}
          step={1}
          disabled={busy || !access.canPut}
        />
      )}
      {conflict && (
        <p role="alert" className={messageClass}>
          Another writer changed this object. Your draft is still here. Copy any edits you need
          before reloading the latest state.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {access.canPut && (
          <Button type="submit" disabled={busy || conflict}>
            {base.exists ? "Save changes" : "Create entry"}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run(reload)}>
          <RefreshCw />
          Discard draft and reload
        </Button>
        {access.canDelete && base.exists && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || conflict}
            onClick={() =>
              setConfirm({ text: `Delete ${id} from this namespace?`, run: () => change("DELETE") })
            }
          >
            <Trash2 />
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}
