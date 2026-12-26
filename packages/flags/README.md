# Versioned feature flags

Install `@usex/sync-store-flags` with a matching Sync Store SDK and API. Open **Feature flags** at `/dashboard/flags` and select a namespace. The same controls are available under **Services → Flags**. A repository belongs to one tenant, project and namespace. Only `main` supplies live evaluations. Switching branches or inspecting a commit in a tab does not change application traffic.

## Review a rollout in the dashboard

1. Choose **New branch** to start from the displayed revision. Select **New flag** or open a flag by name. Each square in the preview represents one percentage point of the configured rollout. The switch and slider take effect when you commit.
2. Use **Test a user** to evaluate the saved revision for a user ID. Select **Compare with main** to review differences before merging. The comparison shows the two snapshots. The merge preserves independent edits on `main` and stops on conflicting changes.
3. Pick a node in **Branch graph** or a message in **Commit history** to inspect a read-only snapshot. **View audit** shows who changed each field and its previous and new values. The history icon beside a flag filters the log by its name across branches.
4. Choose **Back to branch** to leave the snapshot. **Restore to** replaces the entire selected branch with the snapshot in a new revision. Check the target branch and the changes before confirming.

## Evaluate a live flag

```ts
import { featureFlags } from "@usex/sync-store-flags";

const flags = featureFlags({ serverUrl, session, namespace: "web" });
if (await flags.enabled("new-search")) showNewSearch();
```

Browser sessions need POST permission and an explicit `flags:read` grant for the namespace on the parent key. The server uses the signed-in user. Backend callers can supply a user ID as a second argument. Disabled and missing flags return false. A percentage uses a stable per-user bucket across branches. The users list grants early access when enabled. Keep authorization checks independent of flags.

## Work on a branch

Use a dedicated backend key with POST, read and write permissions and the `flags:write` scope for version management. Keep this key off the client. Configurations, previews and historical audits include targeting information. Only trusted operators should have this scope.

```ts
import { featureFlags } from "@usex/sync-store-flags";

const repo = featureFlags({ serverUrl, apiKey, namespace: "web" });
const main = await repo.checkout("main");
await repo.branch("release/search", main.version);
const draft = await repo.checkout("release/search");
const change = await draft.commit("Invite the beta group", [
  { name: "new-search", enabled: true, percent: 5, users: ["user-42"] },
  { name: "legacy-banner", remove: true },
]);

const review = await repo.checkout(change.version);
console.log(await review.enabled("new-search", "user-42"));
console.log(await repo.diff(main.version, review.version));
console.log(await repo.audit(review.version));
```

Checkout by branch returns a frozen page pinned to its version. Its commit helper submits the version it read. Numeric checkout is detached and read-only. Create a branch from that number to edit it. A commit contains 1–32 complete replacements or removals, each flag at most once. Omitting users on a replacement clears the allowlist. To reject existing names use `repo.commit({ branch, expectedVersion, message, changes, createOnly: true })`.

## Publish and restore

After review, merge the exact versions you inspected. Independent changes to enabled, percent and users merge automatically. The users array is one field. Conflicting edits or a deletion against an edit reject the entire merge. HTTP 409 also indicates a moved head. Reopen both branches, inspect the diff and reconcile the changes before retrying.

```ts
const published = await repo.merge({
  branch: "main", expectedVersion: main.version,
  source: "release/search", sourceVersion: review.version,
  message: "Publish the search rollout",
});
```

To roll back the entire namespace, append a new commit. This preserves the published revision and its audit trail.

```ts
await repo.restore({
  branch: "main", expectedVersion: published.version,
  from: main.version, message: "Restore the pre-release configuration",
});
```

Existing `save` and `remove` calls commit directly to main. Use the versioned commit API for optimistic concurrency. Identical saves and removing absent flags do not advance the head. New branch names follow Sync Store branch naming rules. A namespace supports 128 branches including main.

## Inspect changes

`repo.branches()` lists heads. `repo.history({ name: "new-search" })` lists commits that changed a flag, across branches. An optional branch filter matches the branch on which commits were made. Pass the returned before number for the next 50 entries. The baseline is version 0. Version numbers increase across all branches in a namespace. Each version records the parent, merge or restore source when applicable, timestamp, message, authenticated key ID and origin. SSO writes include a pseudonymous operator identifier.

`repo.audit(version)` resolves the previous and new values of each changed field. Use `repo.audit(version, 0, "new-search")` for one flag. Creation and removal show null for the absent side. Checkout, diff and audit return 10 flags per page. Pass next as the offset until it is null. For a stable checkout across pages, pass the numeric version to subsequent calls.

## HTTP and MCP

Use `POST /api/v1/services/{namespace}/flags/{action}` with the normal service headers. For MCP, include namespace in each tool input. The dashboard's **Advanced operations** shows the JSON parameters.

| Tool | Purpose |
| --- | --- |
| `flags-evaluate` | Read a live decision with flags:read |
| `flags-list`, `flags-save`, `flags-remove` | Manage the live configuration |
| `flags-branches`, `flags-branch` | Inspect heads or fork a version |
| `flags-checkout`, `flags-preview` | Open a ref or evaluate one immutable version |
| `flags-commit` | Apply an atomic batch with expectedVersion |
| `flags-history`, `flags-audit`, `flags-diff` | Browse commits and compare fields |
| `flags-merge`, `flags-restore` | Publish reviewed changes or restore a snapshot |

## Upgrade and retention

Upgrade all API replicas before resuming flag writes. Existing live flags are copied into version 0 on the first management operation that needs history. Earlier edits cannot be reconstructed. Writes require MongoDB transactions. The live evaluation path still reads one indexed document. The application never rewrites historical versions. Restrict direct database access because database administrators can change stored records.

History retains previous user lists even after deletion. Include service_flags, flag_repositories, flag_versions, flag_values and applicable encryption keys in your database backup and retention plan. Project archive recovery does not include these collections.
