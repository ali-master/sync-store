# Change data capture

Install `@usex/sync-store-cdc` in a trusted server application. Keep the administrator credential out of the browser.

```ts
import { cdc } from "@usex/sync-store-cdc";
const client = cdc({ serverUrl, apiKey, namespace: "demo" });
const pending = await client.poll({ consumer: "analytics" });
```

Start a consumer on a replica set before writing KV data. Poll repeatedly and acknowledge only after the destination confirms the entire batch. Polling an unacknowledged batch returns the same event IDs. Deduplicate by ID. Values are omitted. Use a scoped KV read for current data. Preserve the oplog for the maximum expected outage. Rebuild the destination from a snapshot with a new consumer if its resume point expires.

Use `forward(client, consumer, deliver)` with an asynchronous destination adapter. For Kafka await a producer send, for RabbitMQ wait for publisher confirmation, for JetStream wait for the publish acknowledgement, for PostgreSQL commit an upsert and for Elasticsearch index by event ID. The adapter must reject on failure.

Pass a connected client to `kafka(producer, topic)`, `rabbit(confirmChannel, queue)`, `jetStream(stream, subject)`, `postgres(pool)` or `elasticsearch(client, index)` and use the resulting callback with `forward`. Provision durable destinations first. For PostgreSQL create `sync_store_changes (id text primary key, payload jsonb not null)`. For RabbitMQ declare the durable queue before publishing. Delivery is at least once. Isolate destinations by project and namespace. These adapters forward change metadata only.

## Operations

Open **Dashboard → Services → Cdc**. Choose the namespace before running an action. Review the JSON before submitting changes.

MCP tools take `namespace` and the action fields. Grant only the tools needed by the operator.

- `cdc-poll`
- `cdc-ack`

Use `POST /api/v1/admin/services/{namespace}/cdc/{action}` with the admin Bearer credential and the usual user and instance headers.
