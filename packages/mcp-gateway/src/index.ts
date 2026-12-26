import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Policy = { keyId: string; perMinute: number; blockSuspicious: boolean };
export function mcpGateway(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    discover: (input: { prefix: string }) =>
      client.adminService<{ name: string; title: string; kind: string }[]>(
        namespace,
        "mcp-gateway",
        "discover",
        input,
      ),
    replay: (input: { inputs: unknown[] }) =>
      client.adminService<{ suspicious: boolean; signals: number; bytes: number }[]>(
        namespace,
        "mcp-gateway",
        "replay",
        input,
      ),
    simulate: (input: { input: unknown }) =>
      client.adminService<{ suspicious: boolean; signals: number; bytes: number }>(
        namespace,
        "mcp-gateway",
        "simulate",
        input,
      ),
    policy: (input: Policy) =>
      client.adminService<Policy>(namespace, "mcp-gateway", "policy", input),
  };
}
