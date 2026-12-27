<p align="center">
  <img src="assets/logo.svg" alt="Sync Store" width="112" height="112" />
</p>

# Sync Store

**Keep your application's data in sync across tabs, devices and connected clients.**

A preference changes in one place. Another client sees it. A connection drops, work
queues locally, and pending changes are sent when the client reconnects. Sync Store
provides the storage, synchronization and recovery tools behind those experiences,
so you can focus on what your application does with the data.

Use it for JSON data such as user preferences, application settings and shared
application state. Run it on your own infrastructure and manage it from one dashboard.

## What you can do

- **Keep connected experiences consistent.** Save a value once and deliver changes
  to authorized clients without building your own broadcasting and reconnect logic.
- **Continue through connection interruptions.** The client keeps pending writes in
  local storage and reconciles with the server after reconnecting.
- **Recover from unwanted changes.** Inspect retained versions, restore individual
  keys, or create branches and checkpoints for a complete user's data snapshot.
- **Give each customer a separate workspace.** Tenants have their own administrators,
  projects, application keys, data and reports.
- **Control access from the dashboard.** Issue and rotate keys, restrict permissions,
  set request quotas, inspect records and manage live connections.
- **Understand how the service is being used.** Explore request trends, quota usage,
  publication health and data growth, then save report views or export CSV.
- **Debug sync across clients.** Inspect offline writes, follow a key between
  clients and replay a conflict in [Sync Store DevTools](#sync-store-devtools).
- **Build shared experiences.** Combine [collaborative documents](apps/docs/content/docs/guides/collab.mdx),
  room presence, channel subscriptions and versioned feature flags.
- **Run backend tasks.** Store expiring keys, coordinate Durable Objects,
  schedule jobs, send webhooks and process queues. The
  [service guide](apps/docs/content/docs/guides/enterprise.mdx) covers deployment
  requirements for search, workflows, agent memory and other extensions.

## See synchronization happen

The [playground](examples/README.md) connects two real clients to your running
installation. Change a value on one side, watch the other update, then disconnect
and reconnect a client to see queued delivery in action.

Install the TypeScript SDK in your application with Bun or npm.

```sh
bun add @usex/sync-store-sdk
# Or use npm
npm install @usex/sync-store-sdk
```

Create a client with a scoped application key in a trusted environment.

```ts
import { SyncStore } from "@usex/sync-store-sdk";

const store = new SyncStore({
  serverUrl: "https://sync.example.com",
  apiKey: applicationKey,
  userId: authenticatedUserId,
  namespace: "production:customer-a:project-a",
  autoConnect: false,
});

await store.connect();
await store.setItem("preferences", { theme: "dark" });
const preferences = await store.getItem("preferences");

// Release the connection when this client is no longer needed.
store.destroy();
```

Use a distinct, stable cache namespace for each backend, tenant and project.
An API key authorizes application access; it does not authenticate the user ID
supplied by a caller. Validate user identity in a trusted application backend and
keep administrator or unrestricted shared keys out of public browser code.

## Sync Store DevTools

![DevTools inspecting a sample conflict with four pending writes on the writer and an empty replica queue](assets/devtools.png)

**DevTools 1.0.0** follows a write from the local outbox to its acknowledgement
and the revision seen by a replica. Press **⌘K** or **Ctrl+K** to jump between tools.

| Question | Where to look |
| --- | --- |
| Why is a write stuck? | Follow the key in Sync DNA, then check the queue, connection and findings in Health. |
| What changed in the document? | Inspect the JSON diff, filter by path and follow a property across versions in JSON X-Ray. |
| Which client is falling behind? | Orbit the live WebGL view in Universe, compare observed revisions and inspect request timing, cache sizes and subscriptions in Profiler. |
| What if a client crashes during reconnect? | Fork the session in Lab, introduce faults, stop at a breakpoint and compare conflict policies. |
| How can my team reproduce this? | Bookmark and replay a `.synctrace`, export HTML or generate a regression test for Bun, Vitest, Jest or Playwright. |

<details>
<summary>Preview the JSON comparison</summary>

![JSON X-Ray aligning changes in the theme, layout and revision fields](assets/devtools-diff.png)

Use **Split** or **Inline** to review edits. **Changes only** filters out unchanged
fields. Expand a property in its history to compare a previous edit.

</details>

### Try the demo

From a checkout with Bun installed, run the following commands at the repository root.

```sh
bun install --frozen-lockfile
bun run --cwd packages/client-sdk build
bun run --cwd packages/devtools build
bun run --cwd examples/react-app dev
```

Choose **DevTools demo** in the playground, or append `?devtools` to the printed
URL to start with the dock open. The sample runs without a database or API key.
Click the orange issue count to find the conflict on `draft`. Drag the six dots
to the left, right or bottom edge, or drop in the middle to float the inspector.
Minimize the dock and drag its floating button to any of the four screen edges.
The browser remembers the button position separately from the panel layout and sizes.
Connect both clients to your development API and open **Sync Store DevTools**
to inspect live events.

![The DevTools timeline docked to the right of both React playground clients](assets/devtools-dock.png)

### Add DevTools to an application

Install the SDK and add DevTools as a development dependency.

```sh
npm install @usex/sync-store-sdk@^0.5.2
npm install --save-dev @usex/sync-store-devtools@^1.0.0
```

Inside the monorepo, use `workspace:*` for both packages. SDK 0.5.2 adds
queue, request and revision details. Earlier compatible versions
provide limited event data. In Vite, attach the dock before connecting the client.

```ts
if (import.meta.env.DEV) {
  const { createDevtools, mountDevtools } = await import("@usex/sync-store-devtools");
  const tools = createDevtools({ Writer: store });
  const unmount = mountDevtools(tools);
  import.meta.hot?.dispose(() => {
    unmount();
    tools.dispose();
  });
}
```

Keys are masked and JSON capture is off by default. Use non-sensitive client
labels. Private exports can contain application data. Review reports before sharing.

### Automate a replay

From the repository root after building, run a budget check or generate a test.

```sh
trace=packages/devtools/test/fixtures/offline.synctrace
node packages/devtools/cli.mjs ci "$trace" --pending 4 --errors 0
node packages/devtools/cli.mjs test "$trace" --runner bun > replay.test.ts
bun run --cwd packages/devtools build:extensions
```

The extension build produces a Chrome folder and a VS Code installer in
`packages/devtools/dist-extensions`. See the [walkthrough](apps/docs/content/docs/guides/devtools.mdx)
for editor setup, multi-tab feeds, the terminal inspector and simulation limits.
The [package reference](packages/devtools/README.md) covers framework integration,
custom panels, authenticated HTTP inspection, read-only MCP tools and opt-in
AI debugging. No AI provider is configured by default.

## Run your own installation

Install **Docker with Compose**. For a fresh installation, clone the repository,
generate secrets once and start the services. Run these commands in a macOS,
Linux or WSL shell.

```sh
git clone https://github.com/ali-master/sync-store.git
cd sync-store
(umask 077 && test ! -e .env && docker run --rm oven/bun:1.4.5 bun -e '
for (const name of ["MONGO_ROOT_PASSWORD", "JWT_SECRET", "CSRF_SECRET"]) {
  console.log(name + "=" + require("node:crypto").randomBytes(32).toString("hex"));
}' > .env)
docker compose up -d --build
docker compose ps -a
docker compose logs api
```

Back up `.env` privately. For an existing installation, follow the
[self-hosting guide](apps/docs/content/docs/guides/self-hosted.mdx) before
changing credentials or upgrading MongoDB.

Once the service is running:

1. Open the [local dashboard](http://localhost:3000/dashboard/) and use the setup code from the server logs.
2. Create and save your administrator key.
3. Issue a separate application key, then connect your application or the playground.

The dashboard serves daily administration; `/api/docs` provides the interactive API
reference. For multiple backend replicas, follow the
[deployment guide](apps/docs/content/docs/guides/deployment.mdx).
For portable Kubernetes installation and pipeline examples, see the
[CI/CD and deployment guide](docs/cicd-deployment.md).
For a portable Kubernetes installation, use the
[Helm chart and installation guide](charts/sync-store/README.md).

## Choose your next step

| Your goal | Start here |
| --- | --- |
| Run Sync Store on your own server | [Self hosting](apps/docs/content/docs/guides/self-hosted.mdx) |
| Install on Kubernetes with Helm | [Helm chart](charts/sync-store/README.md) |
| Connect an application | [Client SDK](packages/client-sdk/README.md) |
| Trace a write across clients | [Sync Store DevTools](packages/devtools/README.md) |
| Explore a working example | [Examples](examples/README.md) |
| Manage credentials and data | [Dashboard guide](apps/docs/content/docs/guides/dashboard.mdx) |
| Separate customer workspaces | [Multi-tenancy](apps/docs/content/docs/guides/multi-tenancy.mdx) |
| Recover data or experiment on a branch | [Branches and commits](apps/docs/content/docs/guides/branches-and-commits.mdx) |
| Investigate usage and delivery | [Operational reports](apps/docs/content/docs/guides/operational-reports.mdx) |
| Contribute or run the source locally | [Development setup](apps/docs/content/docs/getting-started.mdx) |

## What to expect

A successful server mutation records both its data and pending publication work in
one transaction. Delivery is **at least once**: a lost acknowledgement can cause a
retry. Mutation request IDs make supported retries safe, and clients reconcile with
the server after reconnecting. An acknowledgement does not mean every peer has
already received the change.

Concurrent writes use last-write-wins behavior. Branches and commits belong to one
tenant, project and user; they are not a collaborative text editor or a full Git
implementation. Commit snapshots currently have no automatic expiry, so plan storage
and backups. The persistence integration remains early access; review the
[deployment limits](apps/docs/content/docs/guides/deployment.mdx) before production use.

## Work on the project

Follow the development setup first. From the repository root, the main checks are:

```sh
bun run test:types
bun run lint
bun run test
bun run build
```

Runtime requirements and database setup live in the development guide. Integration
tests need explicitly configured, disposable test services; a passing default test
run alone does not verify a deployed installation.

TypeScript 7 compiles the API and checks every TypeScript workspace. The packages
share a tsdown configuration that uses the TypeScript 7 declaration generator.
Run `bun run lint` for Oxlint and Prettier checks across the API, client SDK
and utilities. Run `bun run lint:fix` in one of those workspaces to apply fixes.
The shared `@usex/sync-store-static-analyzer/oxlint` configuration loads the security rules
directly, without requiring ESLint or a second TypeScript compiler.

The root Bun resolutions keep Prisma and the MongoDB 8 driver on BSON 8. This
overrides Prisma's declared driver range. When changing these pins, set
`TEST_DATABASE_URL` to an isolated, migrated database and run
`bun test apps/api/test/integration/mongodb.test.ts` to verify exact Int64 writes.

## License

Apache-2.0.

### One client: SyncStore

Use `new SyncStore(config)` to create a client with explicit credentials (keep
application keys on your server), or `await SyncStore.connect({ serverUrl, session })`
to obtain a ready browser client using a user-bound session. Both paths use the
same `SyncStore` class. The browser connection returns `{ storage, expiresAt }`;
call `storage.destroy()` when finished or before renewing its session.

This is a breaking SDK API change: replace `new RemoteStorage(config)` and
`createRemoteStorage(config)` with `new SyncStore(config)`. Replace the old
`await SyncStore(options)` browser factory with `await SyncStore.connect(options)`.
Use `SyncStoreConfig` for configuration types. The old class and factory are no
longer exported. React hooks are in `/react` and transport utilities in `/advanced`.

## Release packages

All workspaces use `@usex/sync-store-<suffix>`, including the client SDK
(`@usex/sync-store-sdk`) and backend libraries such as `@usex/sync-store-kv`.
Use lowercase words separated by hyphens. Update imports, subpath imports,
workspace dependencies and installation examples together. The root test
command and release workflow check every workspace manifest.

A renamed package needs its own npm publishing configuration. Verify the new
package name and trusted publisher before enabling automated releases.

[Release npm packages](.github/workflows/release-packages.yml) runs on pushes to
`master`. Each library listed in `scripts/release/plan.mjs` is compared with its last reachable stable tag
(`sdk-v*` for the SDK and `<folder>-v*` for the others). Changes outside those
package directories do not trigger publication. For a shared build change,
update the affected packages explicitly.

The workflow increments the patch version unless the manifest already specifies
a higher stable version. It checks types, runs any package tests, builds and
installs the packed libraries in a clean consumer. Node and Bun check both module
formats. An unchanged SDK comes from npm. A changed SDK ships before its dependents.

After verification, the workflow commits the selected versions and Bun lockfile,
publishes the tested archives with provenance and creates a GitHub Release per
package with its own commit list. The API keeps its GitHub Latest designation.

### Maintainer setup and recovery

- Restrict the GitHub environment `npm-production` to the `master` branch.
  The publishing job needs permission to push version commits and create tags.
- For each package, authorize the trusted publisher for `ali-master/sync-store`,
  workflow `release-packages.yml`, environment `npm-production`. Run
  `node scripts/release/trust.mjs --dry-run` to preview, then
  `node scripts/release/trust.mjs` as an npm maintainer with 2FA. Supply package
  names as arguments to configure a subset. No stored npm token is required.
- To resume after a failed run, start **Release npm packages** manually on
  `master`. A committed version without its tag is reused. A matching npm archive
  is skipped. If the integrity differs, investigate before releasing a new version.
