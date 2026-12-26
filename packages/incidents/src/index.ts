import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Update = {
  id: string;
  stage: "investigating" | "mitigating" | "maintenance" | "resolved";
  note: string;
  version: number;
};
export function incidents(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    status: (input: { ids: string[] }) =>
      client.adminService<{ id: string; stage: Update["stage"]; at: string }[]>(
        namespace,
        "incidents",
        "status",
        input,
      ),
    budget: (input: { hours: number; target: number }) =>
      client.adminService<{
        total: number;
        failed: number;
        availability: number | null;
        burn: number | null;
        remaining: number;
      }>(namespace, "incidents", "budget", input),
    timeline: (input: { id: string }) =>
      client.adminService<(Update & { at: string; actor: string })[]>(
        namespace,
        "incidents",
        "timeline",
        input,
      ),
    update: (input: Update) =>
      client.adminService<{ version: number }>(namespace, "incidents", "update", input),
  };
}

type Summary = Awaited<ReturnType<ReturnType<typeof incidents>["status"]>>[number];

/** Render only the operator's public incident IDs, with a bounded shared cache. */
export async function statusPage(
  client: Pick<ReturnType<typeof incidents>, "status">,
  ids: string[],
) {
  const rows = await client.status({ ids });
  const items = rows.map(({ id, stage, at }) => {
    const time = new Date(at).toISOString();
    if (
      !ids.includes(id) ||
      !/^[A-Za-z0-9._-]{1,128}$/.test(id) ||
      !["investigating", "mitigating", "maintenance", "resolved"].includes(stage)
    )
      throw new Error("Invalid incident summary");
    return `<li><strong>${id}</strong> · ${stage} · <time datetime="${time}">${time}</time></li>`;
  });
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Service status</title><main><h1>Service status</h1>${items.length ? "<ul>" + items.join("") + "</ul>" : "<p>No published incidents</p>"}</main></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        "cache-control": "public, max-age=30",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

/** Use only approved public fields. The application owns notification routing and retry policy. */
export function incidentAlerts(source: string, { id, stage, at }: Summary) {
  if (
    ![source, id].every((v) => /^[A-Za-z0-9._-]{1,120}$/.test(v)) ||
    !["investigating", "mitigating", "maintenance", "resolved"].includes(stage)
  )
    throw new Error("Invalid incident summary");
  const summary = `${source} · ${id} · ${stage}`;
  const timestamp = new Date(at).toISOString();
  const dedup_key = source + ":" + id;
  return {
    slack: { text: summary + " · " + timestamp, mrkdwn: false },
    pagerDuty:
      stage === "maintenance"
        ? null
        : stage === "resolved"
          ? { event_action: "resolve", dedup_key }
          : {
              event_action: "trigger",
              dedup_key,
              payload: { summary, source, severity: "error", timestamp },
            },
  };
}
