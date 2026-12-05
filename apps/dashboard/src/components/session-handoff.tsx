import { useId, useRef, useState } from "react";
import {
  ArrowRight,
  Braces,
  Check,
  ChevronDown,
  Copy,
  Monitor,
  Server,
  Ticket,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "./motion/card";
import { Button } from "./motion/button/base";

export const sessionPath = "/my-app/sync-session";

export const sessionCallback = `session: async (signal) => {
    const response = await fetch("${sessionPath}", { cache: "no-store", signal });
    if (!response.ok) throw new Error("Session request failed (" + response.status + ")");
    return response.json();
  }`;

function sessionBrief(publicUrl: string) {
  return `Implement a delegated Sync Store session in this application and deliver the integration contract to the frontend team. Inspect the repository first. Reuse its authentication middleware, routes, configuration, HTTP client, error format and tests.

Application endpoint
Implement GET ${sessionPath} on the application's own origin. Authenticate every request, including renewals. Derive a stable user ID from the authenticated principal. Resolve tenant/project access and the permitted branch on the server (use main for a single-branch app). Ignore caller-supplied identity, upstream URL, API key and branch overrides. Return 401 when signed out and 403 when authorization fails.

Server-to-server request
Configure the Sync Store API origin on the server (this installation's public URL is ${JSON.stringify(publicUrl)}). Load a least-privilege application key from a server secret. It needs read permission and the POST method. Select the key for the authorized tenant/project. Call POST /api/v1/client-sessions with x-api-key, x-user-id, a server-generated x-instance-id and x-branch. Use HTTPS in production, a bounded timeout and the application's rate limiter. Keep credentials and session responses out of logs, telemetry and URLs.

Browser response
Read the upstream JSON payload field. Validate and return HTTP 200 with only { token, expiresAt, userId, branch, cacheScope } as top-level JSON. The token starts with ss_session., expiresAt is a future Unix timestamp in milliseconds, and cacheScope is the server-issued 64-character lowercase hex string. Verify the user and branch match the authorized identity. Preserve the issued values. Send Cache-Control: private, no-store on every response. Use a sanitized error for upstream failures or invalid payloads. Do not cache or share a token between callers.

Frontend handoff
Document the route, application authentication, response types, status codes and server configuration using placeholders for secrets. Include this callback inside SyncStore.connect({ serverUrl, session }):

${sessionCallback}

Use the application's existing authenticated fetch wrapper if it uses bearer authentication. The SDK calls the provider again for automatic renewal. Keep tokens in memory and close the old client on logout or account change.

Acceptance tests
Cover a signed-in user, a signed-out request, attempts to override identity or branch, two distinct users, renewal, upstream timeout and malformed or expired upstream responses. Assert the exact JSON contract and no-store header, and verify that the parent API key cannot appear in the response. Run the tests and provide the frontend team with the resulting integration example and test results.`;
}

export function SessionHandoff({ serverUrl }: { serverUrl: string }) {
  const prompt = sessionBrief(serverUrl);
  const [open, setOpen] = useState(false),
    [copied, setCopied] = useState(false),
    [manual, setManual] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null),
    id = useId();
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setManual(false);
    } catch {
      setCopied(false);
      setOpen(true);
      setManual(true);
      requestAnimationFrame(() => {
        field.current?.focus();
        field.current?.select();
      });
    }
  }
  return (
    <Card className="relative isolate overflow-hidden border-indigo-300/60 bg-gradient-to-br from-indigo-50 via-background to-background dark:border-indigo-400/30 dark:from-indigo-950">
      <CardHeader>
        <div className="mb-1 flex items-center gap-2 text-xs font-semibold tracking-wide text-indigo-700 dark:text-indigo-300">
          <Braces size={16} /> Backend handoff
        </div>
        <CardTitle as="h2">Implement the session endpoint</CardTitle>
        <CardDescription>
          Copy this implementation brief into your backend project’s coding assistant, or share it
          directly with your backend team.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-background/75 px-4 py-3 text-xs">
          <span className="flex items-center gap-2">
            <Monitor size={15} /> Browser
          </span>
          <ArrowRight size={13} aria-hidden="true" />
          <code className="flex items-center gap-2 font-semibold">
            <Server size={15} />
            {sessionPath}
          </code>
          <ArrowRight size={13} aria-hidden="true" />
          <span className="flex items-center gap-2">
            <Ticket size={15} /> Sync Store
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copy()}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            <span aria-live="polite">
              {copied ? "Prompt copied" : "Copy implementation prompt"}
            </span>
          </Button>
          <Button
            variant="ghost"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide prompt" : "Preview prompt"}
            <ChevronDown size={16} className={open ? "rotate-180" : ""} />
          </Button>
        </div>
        <div id={id} hidden={!open}>
          {manual && (
            <p role="status" className="mb-2 text-sm">
              Use your device’s copy command to copy the selected prompt.
            </p>
          )}
          <textarea
            ref={field}
            readOnly
            aria-label="Backend implementation prompt"
            value={prompt}
            className="h-72 w-full resize-y rounded-xl border bg-background p-4 font-mono text-xs leading-6"
          />
        </div>
      </CardContent>
    </Card>
  );
}
