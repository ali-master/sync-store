import { serverStorageOwner } from "../server-storage/access";
import { Injectable } from "@nestjs/common";
import { Tool, type McpContext } from "@nestjs/mcp";
import * as z from "zod";
import { McpAccess, requestId } from "./mcp-access";
import { KvService } from "../kv/kv.service";
import { DurableObjectsService } from "../durable-objects/durable-objects.service";
import { QueuesService } from "../queues/queues.service";
const namespace = z.string().min(1).max(128);
const key = z.string().min(1).max(512);
const version = z.number().int().nonnegative();
const kvGetInput = z.object({ namespace, key });
const kvBatchInput = z.object({ namespace, keys: z.array(key).min(1).max(32) });
const kvListInput = z.object({
  namespace,
  prefix: z.string().optional(),
  cursor: key.optional(),
  limit: z.number().int().optional(),
});
const kvPutInput = z.object({
  namespace,
  key,
  value: z.json(),
  ttlSeconds: z.number().int().positive().optional(),
});
const kvRemoveInput = z.object({ namespace, key });
const objectGetInput = z.object({ namespace, id: key });
const objectListInput = z.object({
  namespace,
  after: key.optional(),
  limit: z.number().int().optional(),
});
const objectPutInput = z.object({
  namespace,
  id: key,
  value: z.json(),
  expectedVersion: version,
  requestId,
});
const objectDeleteInput = z.object({ namespace, id: key, expectedVersion: version, requestId });
const sendInput = z.object({
  namespace,
  value: z.json(),
  delaySeconds: version.optional(),
  maxAttempts: version.optional(),
});
const claimInput = z.object({ namespace, visibilitySeconds: version.optional() });
const ackInput = z.object({ namespace, id: key, lease: key });
const retryInput = z.object({ namespace, id: key, lease: key, delaySeconds: version.optional() });

@Injectable()
export class BackendMcp {
  constructor(
    private readonly access: McpAccess,
    private readonly kv: KvService,
    private readonly objects: DurableObjectsService,
    private readonly queues: QueuesService,
  ) {}
  @Tool({
    name: "queue-failed",
    title: "Inspect failed jobs",
    description:
      "List the latest terminal job identifiers, attempts and times in a queue this key may consume.",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ namespace }),
  })
  async failed(input: { namespace: string }, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "GET",
      scope: "queue:consume",
      namespace: input.namespace,
      path: "queues/" + input.namespace + "/failed",
    });
    return this.queues.failed(serverStorageOwner(actor), input.namespace);
  }
  @Tool({
    name: "kv-get",
    title: "Kv get",
    description:
      "Kv get in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: kvGetInput,
  })
  async kvGet(input: z.infer<typeof kvGetInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "GET",
      scope: "kv:read",
      namespace: ns,
      path: "kv/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.kv.get(owner, ns, input.key);
  }
  @Tool({
    name: "kv-get-many",
    title: "Kv get many",
    description:
      "Kv get many in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: kvBatchInput,
  })
  async kvBatch(input: z.infer<typeof kvBatchInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "POST",
      scope: "kv:read",
      namespace: ns,
      path: "kv/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.kv.getMany(owner, ns, { keys: input.keys });
  }
  @Tool({
    name: "kv-list",
    title: "Kv list",
    description:
      "Kv list in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: kvListInput,
  })
  async kvList(input: z.infer<typeof kvListInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "GET",
      scope: "kv:read",
      namespace: ns,
      path: "kv/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.kv.list(owner, ns, {
      prefix: input.prefix,
      cursor: input.cursor,
      limit: input.limit,
    });
  }
  @Tool({
    name: "kv-put",
    title: "Kv put",
    description:
      "Kv put in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: kvPutInput,
  })
  async kvPut(input: z.infer<typeof kvPutInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "PUT",
      scope: "kv:write",
      namespace: ns,
      path: "kv/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.kv.put(owner, ns, input.key, {
      value: input.value,
      ...(input.ttlSeconds !== undefined && { ttlSeconds: input.ttlSeconds }),
    });
  }
  @Tool({
    name: "kv-delete",
    title: "Kv delete",
    description:
      "Kv delete in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: kvRemoveInput,
  })
  async kvRemove(input: z.infer<typeof kvRemoveInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "DELETE",
      scope: "kv:write",
      namespace: ns,
      path: "kv/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.kv.remove(owner, ns, input.key);
  }
  @Tool({
    name: "object-get",
    title: "Object get",
    description:
      "Object get in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: objectGetInput,
  })
  async objectGet(input: z.infer<typeof objectGetInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "GET",
      scope: "durable-objects:read",
      namespace: ns,
      path: "durable-objects/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.objects.get(owner, ns, input.id);
  }
  @Tool({
    name: "object-list",
    title: "Object list",
    description:
      "Object list in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: objectListInput,
  })
  async objectList(input: z.infer<typeof objectListInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "GET",
      scope: "durable-objects:read",
      namespace: ns,
      path: "durable-objects/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.objects.list(owner, ns, input.after, input.limit);
  }
  @Tool({
    name: "object-put",
    title: "Object put",
    description:
      "Object put in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: objectPutInput,
  })
  async objectPut(input: z.infer<typeof objectPutInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "PUT",
      scope: "durable-objects:write",
      namespace: ns,
      path: "durable-objects/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.objects.put(
      owner,
      ns,
      input.id,
      { value: input.value, expectedVersion: input.expectedVersion },
      input.requestId,
    );
  }
  @Tool({
    name: "object-delete",
    title: "Object delete",
    description:
      "Object delete in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: objectDeleteInput,
  })
  async objectDelete(input: z.infer<typeof objectDeleteInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "DELETE",
      scope: "durable-objects:write",
      namespace: ns,
      path: "durable-objects/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.objects.delete(owner, ns, input.id, input.expectedVersion, input.requestId);
  }
  @Tool({
    name: "queue-send",
    title: "Queue send",
    description:
      "Queue send in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: sendInput,
  })
  async send(input: z.infer<typeof sendInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "POST",
      scope: "queue:send",
      namespace: ns,
      path: "queues/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.queues.send(owner, ns, {
      value: input.value,
      delaySeconds: input.delaySeconds,
      maxAttempts: input.maxAttempts,
    });
  }
  @Tool({
    name: "queue-claim",
    title: "Queue claim",
    description:
      "Queue claim in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: claimInput,
  })
  async claim(input: z.infer<typeof claimInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "POST",
      scope: "queue:consume",
      namespace: ns,
      path: "queues/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.queues.claim(owner, ns, { visibilitySeconds: input.visibilitySeconds });
  }
  @Tool({
    name: "queue-ack",
    title: "Queue ack",
    description:
      "Queue ack in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: ackInput,
  })
  async ack(input: z.infer<typeof ackInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "POST",
      scope: "queue:consume",
      namespace: ns,
      path: "queues/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.queues.settle(owner, ns, input.id, { lease: input.lease }, false);
  }
  @Tool({
    name: "queue-retry",
    title: "Queue retry",
    description:
      "Queue retry in the authorized backend namespace. The API key must allow this operation in the selected namespace.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: retryInput,
  })
  async retry(input: z.infer<typeof retryInput>, ctx: McpContext) {
    const ns = input.namespace;
    const identity = await this.access.authorize(ctx, {
      method: "POST",
      scope: "queue:consume",
      namespace: ns,
      path: "queues/" + ns,
      anonymous: true,
    });
    const owner = serverStorageOwner(identity);
    return this.queues.settle(
      owner,
      ns,
      input.id,
      { lease: input.lease, delaySeconds: input.delaySeconds },
      true,
    );
  }
}
