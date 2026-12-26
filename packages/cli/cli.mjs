#!/usr/bin/env node
import { ServerStorageClient } from "@usex/sync-store-sdk/server";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { cli } from "./dist/index.mjs";
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      profile: { type: "string", default: "default" },
      namespace: { type: "string", default: "default" },
      file: { type: "string" },
      apply: { type: "boolean" },
      json: { type: "boolean" },
      describe: { type: "boolean" },
    },
  });
  let [cmd, action] = positionals;
  if (!cmd || cmd === "help")
    return console.log(
      "sync-store init | interactive | commands | completion | <service> <action> [--describe] [--file input.json] [--namespace demo] [--apply] [--json] [--profile prod]",
    );
  if (!/^[a-zA-Z0-9_]+$/.test(values.profile)) throw Error("Invalid profile");
  if (cmd === "init")
    return writeFileSync(
      join(homedir(), ".sync-store.json"),
      JSON.stringify({ default: { serverUrl: "http://localhost:3000" } }, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  const serverUrl =
    process.env.SYNC_STORE_URL ??
    JSON.parse(readFileSync(join(homedir(), ".sync-store.json"), "utf8"))[values.profile]
      ?.serverUrl;
  const apiKey =
    process.env["SYNC_STORE_KEY_" + values.profile.toUpperCase()] ?? process.env.SYNC_STORE_KEY;
  const options = { serverUrl, apiKey };
  const client = cli(options);
  const print = (value) => console.log(JSON.stringify(value, null, values.json ? 0 : 2));
  if (cmd === "commands") return print(await client.commands());
  if (cmd === "completion")
    return console.log((await client.commands()).map((v) => v.service + " " + v.action).join("\n"));
  if (cmd === "interactive") {
    if (!process.stdin.isTTY || !process.stdout.isTTY || values.json)
      throw Error("Interactive mode requires a terminal");
    const choices = await client.commands();
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      choices.forEach((op, i) => console.log(i + 1, op.service, op.action, op.scope));
      const selected = choices[Number(await terminal.question("Command number: ")) - 1];
      if (!selected) throw Error("Invalid selection");
      ({ service: cmd, action } = selected);
      const op = await client.describe({ service: cmd, action });
      print(op);
      const answer = await terminal.question("JSON body (blank cancels): ");
      if (!answer.trim()) return;
      const body = JSON.parse(answer);
      if (!op.read) {
        const confirmation = cmd + "/" + action + "@" + values.namespace;
        if ((await terminal.question("Type " + confirmation + " to apply: ")) !== confirmation)
          return;
      }
      return print(
        await new ServerStorageClient(options).adminService(values.namespace, cmd, action, body),
      );
    } finally {
      terminal.close();
    }
  }
  const op = await client.describe({ service: cmd, action });
  if (values.describe) return print(op);
  if (!op.read && !values.apply)
    throw Error("Inspect with --describe before authorizing a write with --apply");
  const body = values.file
    ? JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8"))
    : {};
  print(await new ServerStorageClient(options).adminService(values.namespace, cmd, action, body));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
