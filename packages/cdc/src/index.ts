import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
export type Change = { id: string; key: string; action: string };
export function cdc(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    poll: (input: { consumer: string }) =>
      client.adminService<{ batch: string | null; events: Change[] }>(
        namespace,
        "cdc",
        "poll",
        input,
      ),
    ack: (input: { consumer: string; batch: string }) =>
      client.adminService<{ acknowledged: boolean }>(namespace, "cdc", "ack", input),
  };
}
export async function forward(
  client: ReturnType<typeof cdc>,
  consumer: string,
  deliver: (change: Change) => Promise<unknown>,
) {
  const page = await client.poll({ consumer });
  for (const change of page.events) await deliver(change);
  if (page.batch) await client.ack({ consumer, batch: page.batch });
  return page.events.length;
}
