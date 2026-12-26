import { MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import type { Context } from "../../src/domains/services/operation";
import { services } from "../../src/domains/services/catalog";
import { test } from "bun:test";

export function scenario(
  name: string,
  work: (
    ctx: Context,
    call: (action: string, input: unknown, overrides?: Partial<Context>) => Promise<any>,
  ) => Promise<void>,
) {
  const uri = process.env.ENT_TEST_URL;
  (uri ? test : test.skip)(name, (done) => {
    void (async () => {
      const client = new MongoClient(uri!, {
        serverMonitoringMode: "poll",
        serverSelectionTimeoutMS: 3000,
      });
      const native = client.db("test_enterprise_" + randomUUID());
      const ctx: Context = {
        actor: "admin",
        namespace: "test",
        tenant: null,
        project: "test",
        owner: '[null,"test"]',
        via: "admin",
        database: { native, client } as Context["database"],
        queues: null!,
        backups: null!,
      };
      try {
        await work(ctx, async (action, input, overrides) =>
          services[name][action].run({ ...ctx, ...overrides }, input),
        );
      } finally {
        await native.dropDatabase();
        await client.close();
      }
    })().then(() => done(), done);
  });
}
