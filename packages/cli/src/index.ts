import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Command = { service: string; action: string; scope: string; read: boolean };
export function cli(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    commands: () => client.adminService<Command[]>(namespace, "cli", "commands", {}),
    describe: (input: { service: string; action: string }) =>
      client.adminService<{
        scope: string;
        description: string;
        read: boolean;
        sample: Record<string, unknown>;
      }>(namespace, "cli", "describe", input),
  };
}
