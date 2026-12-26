import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Framework =
  "nestjs" | "nextjs" | "fastify" | "hono" | "vue" | "nuxt" | "svelte" | "angular" | "react-native";
export function frameworks(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    setup: (input: { framework: Framework }) =>
      client.adminService<{
        package: string;
        server: boolean;
        install: string;
        credential: string;
        endpoint: string;
      }>(namespace, "frameworks", "setup", input),
  };
}
