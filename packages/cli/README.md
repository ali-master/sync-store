# Command line

Install `@usex/sync-store-cli` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { cli } from "@usex/sync-store-cli";
const client = cli({ serverUrl, apiKey });
const commands = await client.commands();
```

Use the installed `sync-store` binary or `npx @usex/sync-store-cli help` after publication. Run `sync-store init` to create a `~/.sync-store.json` URL profile without overwriting an existing file. Set `SYNC_STORE_URL` and `SYNC_STORE_KEY` in your trusted shell. Use `--profile staging` and `SYNC_STORE_KEY_STAGING` for separate environments. Never use untrusted profile files.

```sh
sync-store commands --json
sync-store completion
sync-store backup capture --describe
sync-store backup capture --apply
sync-store workflows inspect --namespace orders --file request.json
```

Pass `--file -` to read a JSON object from standard input. Writes require `--apply`. Commands operate on the admin service catalog. Protect output in CI.

Run `sync-store interactive` in a trusted terminal to select a command and inspect its sample. A blank body cancels. Writes require entering the full action and namespace. For CI use explicit commands with `--json` and reviewed input.

## Operations

Open **Dashboard → Services → Cli**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `cli-commands`
- `cli-describe`

Use `POST /api/v1/admin/services/{namespace}/cli/{action}` with the admin Bearer credential and the usual user and instance headers.
