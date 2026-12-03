import { test, expect } from "bun:test";
import { Queue } from "../src";

test("worker sends to the configured scope and settles with its lease", async () => {
  const requests: Array<[string, unknown]> = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const path = new URL(req.url).pathname;
      requests.push([path, await req.json()]);
      return Response.json({
        payload: path.endsWith("/claims")
          ? { id: "job", lease: "token", value: 0, attempt: 1 }
          : {},
      });
    },
  });
  try {
    const queue = new Queue<number>({
      name: "jobs",
      apiKey: "test-key",
      serverUrl: server.url.origin,
    });
    await queue.send(0, { maxAttempts: 2 });
    const job = await queue.claim();
    await queue.ack(job!);
    expect(requests).toEqual([
      ["/api/v1/queues/jobs/messages", { value: 0, maxAttempts: 2 }],
      ["/api/v1/queues/jobs/claims", {}],
      ["/api/v1/queues/jobs/messages/job/ack", { lease: "token" }],
    ]);
  } finally {
    server.stop(true);
  }
});
