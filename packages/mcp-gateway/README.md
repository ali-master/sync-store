# MCP gateway

Install `@usex/sync-store-mcp-gateway` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { mcpGateway } from "@usex/sync-store-mcp-gateway";
const client = mcpGateway({ serverUrl, apiKey });
const tools = await client.discover({ prefix: "database-" });
```

Discover registered local MCP routes. Enforce an agent allow-list and approvals first through the existing Agents service. Control tool access in the MCP dashboard. Discovery does not imply authorization.

An administrator sets a per-key fixed UTC minute budget. A tool caller cannot change its own budget through MCP. Suspicious inputs count toward that budget. Simulate returns only counts, never executes requests, and does not echo the input. Matching is a limited heuristic and cannot replace authorization. MCP receipts retain status and timing without arguments.

Pass up to 32 captured inputs to `replay` for an offline policy check. Only counts and risk indicators are returned. The operation never dispatches tools or reproduces side effects.

## Operations

Open **Dashboard → Services → Mcp Gateway**. These settings apply across the project. Use `default` as the namespace. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `mcp-gateway-replay`
- `mcp-gateway-discover`
- `mcp-gateway-simulate`
- `mcp-gateway-policy`

Use `POST /api/v1/admin/services/{namespace}/mcp-gateway/{action}` with the admin Bearer credential and the usual user and instance headers.
