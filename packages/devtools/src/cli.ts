import { parseArgs } from "node:util";
import { readFileSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { diagnose } from "./diagnostics";
import { maxFileSize, parseTrace, redact } from "./replay";
import { renderReport } from "./report";
import { generateTest } from "./generate";
import { simulate } from "./simulation";

export async function run(argv: string[]) {
  const {
    values,
    positionals: [cmd, file],
  } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      pending: { type: "string" },
      ms: { type: "string" },
      bytes: { type: "string" },
      errors: { type: "string" },
      runner: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help || !cmd) {
    console.log(
      "sync-store-devtools inspect|tui|ci|html|test|mcp FILE.synctrace [--pending N] [--ms N] [--bytes N] [--errors N] [--runner bun|vitest|jest|playwright]",
    );
    return 0;
  }
  if (!file || statSync(file).size > maxFileSize) throw new Error("Provide a trace up to 16 MiB");
  const trace = redact(parseTrace(readFileSync(file, "utf8")));
  function limit(v?: string) {
    if (v === undefined) return;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error("Invalid budget");
    return n;
  }
  const d = diagnose(trace, {
    pending: limit(values.pending),
    durationMs: limit(values.ms),
    bytes: limit(values.bytes),
    errors: limit(values.errors),
  });
  switch (cmd) {
    case "mcp": {
      const { createMcpServer } = await import("./mcp");
      const { StdioServerTransport } = await import("@modelcontextprotocol/server/stdio");
      await createMcpServer({ snapshot: () => trace }).connect(new StdioServerTransport());
      break;
    }
    case "html":
      console.log(renderReport(trace));
      break;
    case "test": {
      const runner = values.runner ?? "bun";
      if (runner !== "bun" && runner !== "jest" && runner !== "vitest" && runner !== "playwright")
        throw new Error("Invalid test runner");
      console.log(generateTest(trace, runner));
      break;
    }
    case "ci": {
      const replay = simulate(trace);
      console.log(
        JSON.stringify({
          events: trace.events.length,
          errors: d.errors,
          overBudget: d.overBudget,
          findings: d.findings,
          replayPending: replay.pending.length,
        }),
      );
      return d.overBudget ? 1 : 0;
    }
    case "inspect":
      console.log(JSON.stringify(d, null, 2));
      break;
    case "tui": {
      if (!trace.events.length) {
        console.log("No events");
        break;
      }
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      let pos = 0;
      const draw = () =>
        console.log(
          "\x1b[2J\x1b[HSync Store  " +
            (pos + 1) +
            "/" +
            trace.events.length +
            "  [n] next  [p] previous  [q] quit\n",
          trace.events[pos],
        );
      draw();
      for await (const line of terminal) {
        if (line === "q") break;
        pos = Math.min(trace.events.length - 1, Math.max(0, pos + (line === "p" ? -1 : 1)));
        draw();
      }
      terminal.close();
      break;
    }
    default:
      throw new Error("Unknown command. Run with --help");
  }
  return 0;
}
