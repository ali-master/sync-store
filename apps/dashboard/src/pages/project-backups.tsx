import { Select } from "@/components/motion/select";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/lib/session";
import { useState } from "react";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/motion/card";
import { useConsole } from "@/lib/console-actions";

const transferLimit = 12 * 1024 * 1024;
type Kind = "sync" | "kv" | "objects" | "branches";
type Preview = {
  id: string;
  projectId: string;
  capturedAt: string;
  expiresAt: string;
  sync: number;
  branches: number;
  kv: number;
  objects: number;
  deletedSync: number;
  deletedObjects: number;
};
type Page = { items: Record<string, string | number | boolean>[]; nextOffset: number | null };

export function ProjectBackupsPage({ platform }: { platform: boolean }) {
  const { request, run, busy, setConfirm } = useConsole();
  const { sessionId } = useSession();
  const access = useQuery({
    queryKey: ["project-backup-access", sessionId],
    queryFn: () => request("project-backups/access"),
  });
  const [tenant, setTenant] = useState("");
  const [project, setProject] = useState("default");
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [destination, setDestination] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [kind, setKind] = useState<Kind>("sync");
  const [offset, setOffset] = useState(0);
  const [progress, setProgress] = useState("");
  const path = (route: string, args: Record<string, string> = {}) => {
    const params = new URLSearchParams(args);
    if (tenant.trim()) params.set("tenantId", tenant.trim());
    return "project-backups/" + route + (params.size ? "?" + params.toString() : "");
  };
  const clear = () => {
    setPreview(null);
    setPage(null);
    setDestination("");
    setProgress("");
    setOffset(0);
  };
  async function inspect(id: string, nextKind: Kind, nextOffset: number) {
    const data = await request(
      path("previews/" + encodeURIComponent(id) + "/" + nextKind, { offset: String(nextOffset) }),
    );
    setPage(data);
    setOffset(nextOffset);
    setKind(nextKind);
  }
  async function download() {
    const result = await request(
      path("export", {
        projectId: access.data.canSelectProject ? project.trim() : access.data.projectId,
      }),
      "GET",
      undefined,
      undefined,
      undefined,
      90_000,
    );
    const blob = new Blob([result.archive], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = "sync-store-" + result.summary.projectId + ".ssbackup";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setProgress("Archive downloaded.");
  }
  async function stage() {
    if (!file || file.size < 45 || file.size > transferLimit)
      throw new Error("Choose a Sync Store archive smaller than 12 MiB.");
    clear();
    const archive = await file.text();
    const upload = await request(path("uploads"), "POST", { length: archive.length });
    for (let start = 0, part = 0; start < archive.length; start += upload.partSize, part++) {
      setProgress(
        "Uploading part " + (part + 1) + " of " + Math.ceil(archive.length / upload.partSize),
      );
      await request(path("uploads/" + encodeURIComponent(upload.id) + "/parts/" + part), "POST", {
        data: archive.slice(start, start + upload.partSize),
      });
    }
    const ready = await request(
      path("uploads/" + encodeURIComponent(upload.id) + "/preview"),
      "POST",
    );
    setPreview(ready);
    setProgress("");
    setName("Recovered " + ready.projectId);
    await inspect(ready.id, "sync", 0);
  }
  if (access.isPending) return <p role="status">Loading backup permissions…</p>;
  if (access.isError) return <p role="alert">{access.error.message}</p>;
  return (
    <section className="space-y-5">
      {platform && access.data.canSelectTenant && (
        <Input
          label="Tenant ID"
          placeholder="Leave empty for the platform workspace"
          value={tenant}
          disabled={busy}
          onChange={(v) => {
            setTenant(v);
            clear();
          }}
        />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Export project</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            label="Source project ID"
            value={access.data.canSelectProject ? project : access.data.projectId}
            disabled={busy || !access.data.canSelectProject}
            onChange={setProject}
          />
          <Button
            type="button"
            disabled={busy || !access.data.canExport || !project.trim()}
            onClick={() => void run(download)}
          >
            Download archive
          </Button>
        </CardContent>
      </Card>
      {access.data.canRestore && (
        <Card>
          <CardHeader>
            <CardTitle>Preview and restore an archive</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="block text-sm font-medium">
              Archive file
              <input
                type="file"
                accept=".ssbackup,application/octet-stream"
                disabled={busy}
                className="mt-1 block w-full rounded-md border p-2"
                onChange={(e) => {
                  setFile(e.currentTarget.files?.[0] ?? null);
                  clear();
                }}
              />
            </label>
            <Button type="button" disabled={!file || busy} onClick={() => void run(stage)}>
              Preview archive
            </Button>
            {progress && (
              <p role="status" className="text-sm">
                {progress}
              </p>
            )}
            {preview && (
              <>
                <p className="text-sm">
                  Project {preview.projectId} captured{" "}
                  {new Date(preview.capturedAt).toLocaleString()}. Preview expires{" "}
                  {new Date(preview.expiresAt).toLocaleString()}.
                </p>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt>Sync records</dt>
                    <dd>
                      {preview.sync} ({preview.deletedSync} deleted)
                    </dd>
                  </div>
                  <div>
                    <dt>Branches</dt>
                    <dd>{preview.branches}</dd>
                  </div>
                  <div>
                    <dt>KV entries</dt>
                    <dd>{preview.kv}</dd>
                  </div>
                  <div>
                    <dt>Durable Objects</dt>
                    <dd>
                      {preview.objects} ({preview.deletedObjects} deleted)
                    </dd>
                  </div>
                </dl>
                <label className="block text-sm font-medium">
                  Browse preview
                  <Select
                    label="Browse preview"
                    className="ml-2"
                    value={kind}
                    disabled={busy}
                    onValueChange={(value) => void run(() => inspect(preview.id, value as Kind, 0))}
                    options={[
                      { value: "sync", label: "Sync records" },
                      { value: "branches", label: "Branches" },
                      { value: "kv", label: "KV entries" },
                      { value: "objects", label: "Durable Objects" },
                    ]}
                  />
                </label>
                {page && (
                  <div className="space-y-2">
                    {page.items.length ? (
                      <ul className="divide-y rounded-md border text-sm">
                        {page.items.map((row, index) => (
                          <li className="break-all p-2" key={offset + index}>
                            {Object.entries(row).map(([field, value]) => (
                              <span className="mr-3" key={field}>
                                <strong>{field}</strong> {String(value)}
                              </span>
                            ))}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">No records in this category.</p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || offset === 0}
                        onClick={() =>
                          void run(() => inspect(preview.id, kind, Math.max(0, offset - 50)))
                        }
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || page.nextOffset === null}
                        onClick={() => void run(() => inspect(preview.id, kind, page.nextOffset!))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
                <Input
                  label="New project name"
                  value={name}
                  onChange={setName}
                  maxLength={100}
                  disabled={busy || !!destination}
                />
                <Button
                  type="button"
                  disabled={busy || !name.trim() || !!destination}
                  onClick={() =>
                    setConfirm({
                      text: "Create a new project from this preview?",
                      run: async () => {
                        const result = await request(
                          path("previews/" + encodeURIComponent(preview.id) + "/restore"),
                          "POST",
                          { name: name.trim() },
                          undefined,
                          undefined,
                          90_000,
                        );
                        setDestination(result.projectId);
                      },
                    })
                  }
                >
                  Restore as new project
                </Button>
                {destination && (
                  <p role="status" className="text-sm">
                    Restored project ID <code>{destination}</code>. Create a project-bound
                    application key to connect a client.
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
