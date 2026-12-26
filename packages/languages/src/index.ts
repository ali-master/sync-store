import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Language = "python" | "go" | "rust" | "php" | "java" | "csharp" | "dart" | "swift";
export function languages(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    routes: () =>
      client.adminService<{ name: string; path: string; scope: string }[]>(
        namespace,
        "languages",
        "routes",
        {},
      ),
    contract: (input: { name: string }) =>
      client.adminService<{ path: string; scope: string; schema: unknown; sample: unknown }>(
        namespace,
        "languages",
        "contract",
        input,
      ),
    generate: (input: { language: Language }) =>
      client.adminService<{ source: string }>(namespace, "languages", "generate", input),
  };
}
