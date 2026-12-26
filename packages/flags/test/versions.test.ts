import { expect, test } from "bun:test";
import { featureFlags } from "../src";

test("a checkout pins previews and optimistic writes to the original head", async () => {
  const calls: unknown[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const action = new URL(req.url).pathname.split("/").pop();
      calls.push([action, await req.json()]);
      return Response.json({
        payload:
          action === "checkout"
            ? {
                branch: "test",
                version: 42,
                items: [{ name: "search", enabled: true, percent: 10, users: ["beta"] }],
                total: 1,
                next: null,
              }
            : { enabled: true },
      });
    },
  });
  try {
    const repo = featureFlags({ serverUrl: server.url.origin, apiKey: "test", namespace: "web" });
    const branch = await repo.checkout("test");
    expect(Object.isFrozen(branch)).toBe(true);
    expect(Object.isFrozen(branch.items)).toBe(true);
    expect(Object.isFrozen(branch.items[0])).toBe(true);
    expect(Object.isFrozen(branch.items[0].users)).toBe(true);
    expect(await branch.enabled("search", "user")).toBe(true);
    const changes = [{ name: "search", remove: true as const }];
    await branch.commit("Remove search", changes);
    const detached = await repo.checkout(42);
    expect(() => detached.commit("Forbidden", changes)).toThrow("Branch from this version");
    expect(calls).toEqual([
      ["checkout", { ref: "test", offset: 0 }],
      ["preview", { version: 42, name: "search", user: "user" }],
      ["commit", { branch: "test", expectedVersion: 42, message: "Remove search", changes }],
      ["checkout", { ref: 42, offset: 0 }],
    ]);
  } finally {
    server.stop(true);
  }
});
