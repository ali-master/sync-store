# Project version control

Install `@usex/sync-store-version-control` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { versionControl } from "@usex/sync-store-version-control";
const client = versionControl({ serverUrl, apiKey });
const head = await client.checkout({ branch: "main" });
```

Fork main, edit a complete map of resource paths such as `kv/theme` or `flags/beta` and commit with the observed tip. Omitting a path deletes it. A proposal consists of the branch and exact source and target tips. Review its diff and have a different operator submit the merge. A stale proposal or divergent update to one path fails. Commit the resolved snapshot and review again.

These are staged configurations. Merging updates main in the repository. It does not write to production KV or activate flags. Use an application deployment step to apply reviewed resources. Exclude credentials and keep each snapshot under 128 KiB.

Follow `history` from a branch tip and pass `next` as `before` to continue. Read a previous snapshot by revision ID. Apply one commit with `cherryPick` or its inverse with `revert` on a working branch. Each operation requires the expected tip and preserves the original revision. Resolve conflicting paths explicitly in a new commit.

Call `propose` with the branch and both exact tips. List stored reviews with `proposals`. In the dashboard open a diff to compare current and proposed values. A proposer cannot merge their own request. When either tip moves, inspect the new diff and open a fresh request.

## Operations

Open **Dashboard → Services → Version Control**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `version-control-propose`
- `version-control-proposals`
- `version-control-history`
- `version-control-snapshot`
- `version-control-cherry-pick`
- `version-control-revert`
- `version-control-checkout`
- `version-control-branch`
- `version-control-commit`
- `version-control-diff`
- `version-control-merge`

Use `POST /api/v1/admin/services/{namespace}/version-control/{action}` with the admin Bearer credential and the usual user and instance headers.
