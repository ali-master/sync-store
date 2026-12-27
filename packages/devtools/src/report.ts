import type { Devtools, Trace } from "./recorder";
import { brand, clock, escape, inspect, summary, timeline } from "./view";
import { styles } from "./styles";

export function renderReport(trace: Trace): string {
  const { events } = trace;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>Sync Store · Trace report</title><style>${styles}</style>
    <body><main class="report"><header>${brand}<span>Trace report</span></header>
    <h2>Session timeline · ${events.length} events</h2>
    <div class="tracks">${timeline(trace, events.length - 1)}</div>
    <h2>Event log · UTC</h2>
    ${events.map((event) => `<details><summary>#${escape(event.id)} · ${clock(event.at)} · ${escape(event.client)} · ${escape(event.kind)} · ${escape(summary(event))}</summary>${inspect(event)}</details>`).join("") || "No events captured."}
    </main></body></html>`;
}

/** Mount on a dedicated development route behind the host's own authorization. */
export function createDevtoolsHandler(
  tools: Devtools,
  authorize: (request: Request) => boolean | Promise<boolean>,
) {
  return async (request: Request): Promise<Response> => {
    const headers = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    };
    if (request.method !== "GET")
      return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
    if ((await authorize(request)) !== true) return new Response(null, { status: 403, headers });
    const trace = tools.snapshot();
    if (request.headers.get("Accept")?.includes("application/json"))
      return Response.json(trace, { headers });
    return new Response(renderReport(trace), {
      headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
    });
  };
}
