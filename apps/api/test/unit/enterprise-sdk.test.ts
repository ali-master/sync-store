import { expect, test } from "bun:test";
import { forwardAudit } from "../../../../packages/audit/src";
import {
  forward,
  kafka,
  postgres,
  jetStream,
  rabbit,
  elasticsearch,
} from "../../../../packages/cdc/src";
import { edgeHandler } from "../../../../packages/edge/src";
import { nearest } from "../../../../packages/regions/src";
import { sessionRoute } from "../../../../packages/nextjs/src";
import { sessionHandler as fastify } from "../../../../packages/fastify/src";
import { sessionHandler as hono } from "../../../../packages/hono/src";
import { sessionProvider } from "../../../../packages/nestjs/src";
import { useSyncStatus } from "../../../../packages/vue/src";
import { bindClientStatus } from "../../../../packages/nuxt/src";
import { statusStore } from "../../../../packages/svelte/src";
import { bindStatus } from "../../../../packages/angular/src";
import { externalStore } from "../../../../packages/react-native/src";

test("a failed broker acknowledgement keeps the batch available for replay", async () => {
  const change = { key: "id", action: "delete", id: "unique" };
  let acknowledgements = 0;
  const source = {
    async poll() {
      return { batch: "batch", events: [change] };
    },
    async ack() {
      acknowledgements++;
      return { acknowledged: true };
    },
  };
  await expect(
    forward(
      source,
      "q",
      rabbit(
        {
          sendToQueue(_q, _msg, _opts, confirm) {
            confirm(Error("nack"));
            return false;
          },
        },
        "queue",
      ),
    ),
  ).rejects.toThrow("nack");
  expect(acknowledgements).toBe(0);
  const sinks = [
    kafka(
      {
        async send(record) {
          expect(record.acks).toBe(-1);
        },
      },
      "changes",
    ),
    jetStream(
      {
        async publish(_subject, _data, opts) {
          expect(opts.msgID).toBe(change.id);
        },
      },
      "updates",
    ),
    postgres({
      async query(_query, values) {
        expect(values[0]).toBe(change.id);
      },
    }),
    elasticsearch(
      {
        async index(input) {
          expect(input.id).toBe(change.id);
        },
      },
      "updates",
    ),
  ];
  for (const sink of sinks) await forward(source, "q", sink);
  expect(acknowledgements).toBe(4);
});
test("audit forwarding verifies the external checkpoint before sending any rows", async () => {
  let delivered = 0;
  const client = {
    verify: async () => ({
      entries: [{ seq: 5, event: "{}", signature: "signed", previous: "x", digest: "y" }],
      next: 5,
      digest: "y",
      more: false,
    }),
  } as Parameters<typeof forwardAudit>[0];
  await expect(
    forwardAudit(client, { seq: 4, digest: "other" }, async () => {
      delivered++;
    }),
  ).rejects.toThrow("Discontinuous");
  expect(delivered).toBe(0);
  expect(
    (
      await forwardAudit(client, { seq: 4, digest: "x" }, async () => {
        delivered++;
      })
    ).seq,
  ).toBe(5);
  expect(delivered).toBe(1);
});
test("the edge checks identity before calling the reader", async () => {
  let reads = 0;
  const serve = edgeHandler(
    async () => ++reads,
    async (_req, key) => key === "public",
  );
  const ctx = { waitUntil() {} };
  expect((await serve(new Request("https://test/private"), ctx)).status).toBe(403);
  expect(reads).toBe(0);
  expect(await (await serve(new Request("https://test/public"), ctx)).json()).toBe(1);
});
test("read routing tolerates a failed region and write routing excludes the standby", async () => {
  const peer = (local: string) =>
    ({
      async status() {
        return { local, primary: "eu", allowed: ["eu", "us"], version: 1 };
      },
    }) as Parameters<typeof nearest>[0][number];
  const eu = peer("eu"),
    us = peer("us");
  expect(await nearest([us, eu], true)).toBe(eu);
  await expect(nearest([us], true)).rejects.toThrow();
});
test("application adapters refuse unauthenticated sessions without delegation", async () => {
  let delegated = 0;
  const client = {
    async clientSession() {
      delegated++;
      return { token: "private" };
    },
  } as unknown as Parameters<typeof sessionRoute>[0];
  const denied = async () => null;
  const url = new Request("https://app.test/session");
  const reply = {
    header() {},
    code(status: number) {
      expect(status).toBe(401);
    },
    json(body: object, status: number) {
      return Response.json(body, { status });
    },
  };
  expect((await sessionRoute(client, denied)(url)).status).toBe(401);
  await fastify(client, denied)(url, reply);
  expect((await hono(client, denied)(reply)).status).toBe(401);
  expect(await sessionProvider(client, denied).useValue(url, reply)).toBeNull();
  expect(delegated).toBe(0);
  const response = await sessionRoute(client, async () => ({ userId: "server" }))(url);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(delegated).toBe(1);
});
test("all reactive integrations release their status subscriptions", () => {
  let count = 0;
  const client = {
    getStatus: () => ({}),
    on: () => {
      count++;
      return () => {
        count--;
      };
    },
  } as unknown as Parameters<typeof useSyncStatus>[0];
  const stops: (() => void)[] = [];
  const dispose = (stop: () => void) => stops.push(stop);
  useSyncStatus(client, { value: client.getStatus() }, dispose);
  bindClientStatus(client, (_name, init) => ({ value: init() }), dispose, "qa");
  bindStatus(client, { set() {} }, { onDestroy: dispose });
  dispose(statusStore(client).subscribe(() => {}));
  dispose(externalStore(client).subscribe(() => {}));
  expect(count).toBe(5);
  stops.forEach((stop) => stop());
  expect(count).toBe(0);
});

import { statusPage, incidentAlerts } from "../../../../packages/incidents/src";
test("status pages and notification payloads omit operator notes and reject unapproved IDs", async () => {
  const row = {
    id: "api",
    stage: "investigating" as const,
    at: new Date().toISOString(),
    note: "private details",
  };
  const client = { status: async () => [row] };
  const response = await statusPage(client, ["api"]);
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
  const text = await response.text();
  expect(text).toContain("investigating");
  expect(text).not.toContain("private details");
  await expect(statusPage(client, ["other"])).rejects.toThrow();
  const alert = incidentAlerts("west", row);
  expect(alert.pagerDuty?.event_action).toBe("trigger");
  expect(JSON.stringify(alert)).not.toContain("private details");
  expect(incidentAlerts("west", { ...row, stage: "maintenance" }).pagerDuty).toBeNull();
  expect(incidentAlerts("west", { ...row, stage: "resolved" }).pagerDuty).toEqual({
    event_action: "resolve",
    dedup_key: alert.pagerDuty?.dedup_key,
  });
  expect(() => incidentAlerts("west", { ...row, id: "<script>" })).toThrow();
});
