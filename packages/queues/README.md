# @usex/sync-store-queues

Create a named job queue from a trusted backend. Each queue is isolated by tenant and project. Producers need the `queue:send` scope and workers need `queue:consume`. Both require POST access. The same pinned post-quantum transport options are supported as in the KV package.

```ts
import { Queue } from "@usex/sync-store-queues";

const queue = new Queue<{ reportId: string }>({ name: "reports", serverUrl, apiKey });
await queue.send({ reportId: "weekly" }, { delaySeconds: 30, maxAttempts: 5 });

const job = await queue.claim({ visibilitySeconds: 120 });
if (job) {
  try {
    await generateReport(job.value.reportId, { idempotencyKey: job.id });
  } catch (error) {
    await queue.retry(job, 15);
    throw error;
  }
  await queue.ack(job);
}
```

Delivery is at least once. A crash or expired lease can deliver the same job again. Deduplicate side effects using the job ID and size the visibility window for the work. Empty claims return null; add a delay in worker polling loops. Enqueuing the same input twice creates two jobs. A worker can acknowledge or release only its active lease. Delays support up to 30 days, visibility up to an hour, and retries up to 100 attempts. Exhausted jobs remain in MongoDB for operator inspection. The dashboard lists the latest 100 failed jobs per queue and includes no message bodies.
