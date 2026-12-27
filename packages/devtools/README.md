# Sync Store DevTools 1.0

Trace a write from a local edit to the durable queue, transport request and server acknowledgement. Compare that revision with a replica, replay a session, then test another outcome without touching the application.

## Install

```sh
npm install @usex/sync-store-sdk@^0.5.2
npm install --save-dev @usex/sync-store-devtools@^1.0.0
```

The SDK peer range starts at 0.5.1. Use 0.5.2 or later for queue inspection, transport spans and revision linking. Both ESM and CommonJS are included. Use ESM for browser builds.

## Run the playground

Use Bun in a Sync Store checkout. The development playground already depends on the package.

```sh
bun install --frozen-lockfile
bun run --cwd packages/client-sdk build
bun run --cwd packages/devtools build
bun run --cwd examples/react-app dev
```

Choose **DevTools demo** or append `?devtools` to the playground URL to open a sample trace in the dock. Drag the six dots to an edge (left, right or bottom) or drop away from the edges to float. Click the dots for a position picker. Drag the inner edge handle or the floating window’s lower-right corner to resize. When minimized, drag the floating button with a mouse or touch. A dotted guide previews the closest screen edge. Release to snap, or press Escape to cancel. Click the button to resume at the same event. Connecting both clients replaces the sample with the live inspector. The production playground excludes the inspector.

## Attach to existing clients

```ts
if (import.meta.env.DEV) {
  const { createDevtools, mountDevtools } = await import("@usex/sync-store-devtools");
  const tools = createDevtools({ Writer: writer, Replica: replica }, { limit: 500 });
  const unmount = mountDevtools(tools);
  import.meta.hot?.dispose(() => {
    unmount();
    tools.dispose();
  });
}
```

By default, the dock starts minimized. For a demo, use `mountDevtools(trace, undefined, { dock: { defaultOpen: true, label: "Demo", reserveSpace: true } })`. The optional `reserveSpace` setting adds room below the page for the bottom dock. On wider screens, the playground uses the host’s `data-edge` and `--dock-width` to fit beside a side dock. Pass an existing button as `dock.trigger` to let it toggle the dock.

Dock preferences are shared by the demo and live inspector on the same origin. The `sync-store:devtools:dock:v1` localStorage entry contains the selected position, expanded state, bottom height, independent left and right widths and floating rectangle. The same entry stores the minimized button’s edge and relative position along it, so it stays in reach when the window changes size. Moving the button leaves the panel layout intact. If storage is unavailable, the dock keeps those preferences until unmount. Inline inspectors skip this setting.

Use a development flag appropriate for your host. Mount before connecting to include the handshake. Pass a DOM element as the second argument to mount inline. Call both cleanup functions on app teardown. Neither function closes a client. The UI uses a shadow root. Importing the recorder or report generator does not require a DOM.

## Read the evidence

| Tool | What to try |
| --- | --- |
| Timeline | Scrub by event order, step with arrow keys, pause, replay at 0.5× to 4× and follow live again. One peak represents one observation. Its height caps at five pending writes. |
| JSON X-Ray | Select a captured change, expand the trees, query a path such as `$.items[*].name` and inspect property history, repeats, types and encoded sizes. |
| Sync DNA | Follow a write alias from queue to ACK. Match a replica's observed revision to a server record ID and version. Rows labeled “same key” are circumstantial. |
| Health | Review evidence-linked findings, pending operations, schema changes, key heat, counts and latency. |
| Profiler | Inspect request spans under each write, HTTP results and socket operations. Sample cache bytes, listener counts and active subscription leases. |
| Universe | Orbit or zoom the WebGL scene, focus a key and select a client. Color reflects connection and backlog. The center represents the shared service. Particles replay recent activity at illustrative speed. |
| Lab | Fork at a selected event, modify a local write, vary fault settings and compare outcomes. |
| Sessions | Bookmark a frozen event, save or import a .synctrace file, or compare event counts against another session. |
| Tabs | Listen to redacted snapshots from an explicitly enabled same-origin tab. |
| Tests | Generate a deterministic test for Bun, Vitest, Jest or Playwright. |

In JSON X-Ray, choose **Split** to align values by key or array index or **Inline** to stack edits. **Changes only** hides unchanged fields. Expand a nested property to see its children. The comparison distinguishes absent fields from explicit nulls. Highlighted spans show which part of a string changed. Select a path to open earlier edits on that key. The controls support the keyboard and respect reduced motion. SelectBox renders the same icon, checkmark and animated list in Chromium, Firefox and WebKit. Open it with Enter, Space or an arrow key. Type a prefix to find an option, move with the arrow keys or Home and End, then press Enter to select. Escape cancels the selection. Tab continues to the next control.

Press Ctrl+K or ⌘K for the command palette. The orange counter jumps between issues. Timeline spacing represents order. The inspector uses UTC timestamps. Playback advances two events per second at 1×. Pausing freezes the view while recording continues. **Go live** discards the frozen or imported view. Save annotations before returning to live mode.

### Data boundaries

- `createDevtools(clients, { limit, showKeys, captureValues })` accepts 1–64 non-sensitive labels. The recorder retains 300 events by default, configurable from 1 to 5,000. Aliases can change after eviction.
- `showKeys` and `captureValues` default to false. The former reveals key names up to 256 characters. The latter records previous and new JSON plus metadata up to a combined 32 KiB per change. Larger changes retain summary fields. Use these options only with disposable data. Metadata and JSON may contain secrets.
- The recorder omits raw transport bodies, headers, error messages and credentials from protocol events. The SDK's `inspectSync()` returns real local key names to the recorder. `tools.resources()` applies the configured key policy. Counts are current samples, not a reconstruction of past heap contents.
- `tools.subscribe(listener)` returns a stop function. `tools.snapshot()` returns an independent copy. Use `mountDevtools(trace, element)` for trusted snapshots. Decode external files with `parseTrace` first. The reader validates the format, client references, event order and JSON. Files are limited to 16 MiB.
- `serializeTrace(trace)` redacts names and removes payloads, notes and unrecognized operation names. Use `serializeTrace(trace, { includePrivate: true })` only for local, private work. `annotate(trace, id, text)` adds or replaces a note. Empty text removes it.
- `renderReport(trace)` creates a standalone HTML summary, retaining the supplied labels and key names. Use `renderReport(redact(trace))` before sharing. Trace timing and counts may still be sensitive.
- A client ACK confirms a successful response to that client. An observed revision proves only that the instrumented client observed that revision. One trace should group comparable clients in a single scope. Missing links, old SDKs, truncated history and a deletion without a revision leave gaps. Convergence reports the last observed revisions and cannot certify global consistency.

## Simulate a failure

```ts
import { fork, simulate, scenarios } from "@usex/sync-store-devtools/simulation";

const draft = fork(trace, 17, trace.events.slice(17));
const config = { ...scenarios["Subway Mode"], seed: 7, policy: "first" as const };
const paused = simulate(draft, config, draft.events.length, { pendingAbove: 2 });
const outcome = simulate(draft, config);
```

The example assumes sequential IDs beginning at 1. In general, pass an event ID to `fork` and a count of events to `simulate`. Fork copies the prefix and appends the provided alternatives. The optional fifth argument to `simulate` skips breakpoint evaluation through that many events. The Lab replays the prefix deterministically to step or continue. Saved branches live in the open lab. Leaving the panel discards them.

| Setting | Meaning |
| --- | --- |
| `latencyMs`, `loss`, `duplicate`, `reorder`, `seed` | Delay, independent probabilities from 0 to 1, deterministic jitter and seed |
| `partition`, `offlineUntil` | Client labels blocked from dispatch and number of initial events held offline |
| `skewMs` | Signed clock offsets by client label |
| `crashAt`, `reconnects` | One-based crash step with a retained queue, then up to 100 recovery attempts |
| `quotaBytes` | Cap on simulated queued payload bytes |
| `policy` | Last timestamp wins, first accepted write wins or shallow object merge using `last`, `first` or `merge` |

Breakpoints combine `key`, `kind`, `pendingAbove`, `retryAbove` and `bytesAbove`. Use **Run to breakpoint** to start over or **Continue** to move past a stop. The presets model subway, elevator, airplane, high traffic and a returning offline client. The simulation uses observed local writes, connection events and a virtual clock. Missing values become event tokens. It does not kill processes, intercept packets or modify a real database.

## Profiles, plugins and application frameworks

```ts
import { definePlugin, monitor, mountDevtools } from "@usex/sync-store-devtools";

const counter = definePlugin({
  name: "Counts",
  mount(element, trace) {
    element.textContent = String(trace.events.length);
  },
});
const budgets = { pending: 5, durationMs: 300, bytes: 65536, errors: 0 };
const stop = monitor(tools, budgets, alert => console.warn(alert.id, alert.cause));
const unmount = mountDevtools(tools, undefined, { plugins: [counter], budgets });
```

Trusted plugins receive a snapshot and cursor and may return cleanup. Call `stop()` and `unmount()` on teardown. The profiler measures SDK operations and cache sizes. It has no access to the browser's full heap or raw network frames.

The following subpaths are relative to `@usex/sync-store-devtools`. Lifecycle adapters take a stable `setup` object containing `clients` and optional `target`, `capture` and `panel`. Supply the lifecycle hooks from your framework to avoid duplicate runtime installations.

| Entry | Usage in a development-only module |
| --- | --- |
| `/vite` | `attachVite(import.meta.hot, setup)` |
| `/react` | `useSyncDevtools(useEffect, setup)` in a component |
| `/vue` | `useSyncDevtools({ onMounted, onUnmounted }, setup)` |
| `/nuxt` | `defineNuxtPlugin(syncDevtoolsPlugin(setup))` in a client plugin with Vue 3.5+ |
| `/svelte` | `useSyncDevtools(onMount, setup)` |
| `/next` | `export const { GET } = devtoolsRoute(tools, authorize)` on a dedicated route with dynamic rendering |
| `/tabs` | `publishTab(tools, channel)` returns a cleanup function. Use `watchTabs(channel, listener)` or the Tabs panel in a second tab. |

Same-origin scripts can read the channel. Enable it only in development. The browser bridge `exposeToExtension(tools)` also exposes a redacted snapshot until its cleanup function runs.

## HTTP, agents and AI

```ts
import { createDevtoolsHandler } from "@usex/sync-store-devtools";
const inspect = createDevtoolsHandler(tools, async (request) => {
  const session = await getDeveloperSession(request);
  return session?.canInspectSync === true;
});
```

Mount this Request → Response handler on a dedicated development route. Only an explicit true admits a GET request. The default response is HTML. `Accept: application/json` returns the configured snapshot, including private fields when enabled. The handler opens no port and observes only the clients in its own process.

`/mcp` exports `createMcpServer(tools)` with three read-only tools, `sync_diagnose`, `sync_lineage` and `sync_regression`. The CLI can expose a saved session over stdio.

```ts
import { askDebugger } from "@usex/sync-store-devtools/ai";

// On the trusted backend, after authenticating the developer and checking consent
const answer = await askDebugger(trace, question, { model, consent });
```

Supply a Vercel AI SDK language model and per-request consent. The request includes the question, up to 100 redacted events and up to 30 findings. Do not put secrets in questions. The AI panel appears when `mountDevtools` receives an `ask(trace, question)` callback returning `{ text, evidence: number[] }`. It asks for confirmation before invoking your callback. Keep provider credentials on the server. Evidence links are restricted to event IDs in the request.

## Terminal, CI and editors

```sh
sync-store-devtools inspect session.synctrace
sync-store-devtools tui session.synctrace
sync-store-devtools ci session.synctrace --pending 5 --ms 500 --bytes 65536 --errors 0
sync-store-devtools html session.synctrace > report.html
sync-store-devtools test session.synctrace --runner bun > replay.test.ts
sync-store-devtools mcp session.synctrace
```

The CLI redacts loaded sessions. TUI commands are n, p and q followed by Enter. CI exits 1 on exceeded budgets and 2 on invalid input. Generated tests replay the isolated model's expected write order and pending IDs. They require the selected runner and the package. Run the generated test in your project to check future regressions.

Run `bun run build:extensions` in this package. Load `dist-extensions/chrome` as an unpacked Chrome extension or install `dist-extensions/sync-store-devtools.vsix` in VS Code. In Chrome click **Connect to inspected app** after exposing the bridge. In VS Code use **Sync Store: Open Trace**.

## Verification

```sh
bun run test:types
bun run test
bun run build
node scripts/consumer.mjs
# Start the playground on port 5187 first
bunx playwright install chromium firefox webkit
bun run test:browser
bun run test:select
bun run build:extensions
# Exercise both bundled viewers with simulated host messages in Chromium
bun run test:extensions
```
