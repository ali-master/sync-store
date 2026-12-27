import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Devtools } from "./recorder";
import { redact } from "./replay";
import { diagnose, lineage } from "./diagnostics";
import { generateTest } from "./generate";

export function createMcpServer(tools: Pick<Devtools, "snapshot">) {
  const server = new McpServer({ name: "sync-store-devtools", version: "1.0.0" });
  const reply = (value: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  });
  const snapshot = () => redact(tools.snapshot());
  server.registerTool(
    "sync_diagnose",
    {
      description: "Inspect redacted client states and recent findings",
      inputSchema: z.object({}),
    },
    async () => {
      const { clients, findings, errors } = diagnose(snapshot());
      return reply({ clients, errors, findings: findings.slice(-100) });
    },
  );
  server.registerTool(
    "sync_lineage",
    {
      description: "Follow a write or revision by event number",
      inputSchema: z.object({ id: z.number().int().positive() }),
    },
    async ({ id }) => reply(lineage(snapshot(), id).slice(-100)),
  );
  server.registerTool(
    "sync_regression",
    {
      description: "Generate an isolated regression test",
      inputSchema: z.object({ runner: z.enum(["bun", "vitest", "jest", "playwright"]) }),
    },
    async ({ runner }) => reply(generateTest(snapshot(), runner)),
  );
  return server;
}
