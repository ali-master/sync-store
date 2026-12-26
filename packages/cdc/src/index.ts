import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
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

type Sink = (event: Change) => Promise<unknown>;

/** Use a connected producer or confirmed channel. The consumer checkpoint follows broker acknowledgement. */
export function kafka(
  producer: {
    send: (record: {
      topic: string;
      acks: -1;
      messages: { key: string; value: string }[];
    }) => Promise<unknown>;
  },
  topic: string,
): Sink {
  return (event) =>
    producer.send({
      topic,
      acks: -1,
      messages: [{ key: event.key, value: JSON.stringify(event) }],
    });
}
export function jetStream(
  stream: {
    publish: (subject: string, data: Uint8Array, options: { msgID: string }) => Promise<unknown>;
  },
  subject: string,
): Sink {
  return (event) =>
    stream.publish(subject, new TextEncoder().encode(JSON.stringify(event)), { msgID: event.id });
}
export function rabbit(
  channel: {
    sendToQueue: (
      queue: string,
      data: Buffer,
      options: { persistent: true; messageId: string },
      confirm: (error: Error | null) => void,
    ) => boolean;
  },
  queue: string,
): Sink {
  return (event) =>
    new Promise<void>((resolve, reject) => {
      channel.sendToQueue(
        queue,
        Buffer.from(JSON.stringify(event)),
        { persistent: true, messageId: event.id },
        (err) => (err ? reject(err) : resolve()),
      );
    });
}
export function postgres(db: {
  query: (text: string, values: string[]) => Promise<unknown>;
}): Sink {
  return (event) =>
    db.query(
      "INSERT INTO sync_store_changes (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING",
      [event.id, JSON.stringify(event)],
    );
}
export function elasticsearch(
  client: { index: (args: { index: string; id: string; document: Change }) => Promise<unknown> },
  index: string,
): Sink {
  return (event) => client.index({ index, id: event.id, document: event });
}
