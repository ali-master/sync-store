import { expect, test } from "bun:test";
import { serviceClient } from "../src";
import { browserConnectivity } from "../src/core/network-manager";
test("service requests reject insecure origins, ambiguous credentials and invalid routes before fetching", async () => {
  const options = { serverUrl: "http://localhost", apiKey: "secret" };
  expect(() => serviceClient({ ...options, serverUrl: "http://example.org" }, "flags")).toThrow();
  expect(() => serviceClient({ ...options, postQuantumPublicKey: "key" }, "flags")).toThrow();
  expect(() =>
    serviceClient(
      {
        ...options,
        session: async () => {
          throw new Error();
        },
      },
      "flags",
    ),
  ).toThrow();
  const request = serviceClient(options, "flags");
  await expect(request("evaluate", {}, "../admin")).rejects.toThrow("Invalid service route");
});
test("an offline browser never requests a session and redirects cannot forward its token", async () => {
  let issued = 0,
    forwarded = false;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/forward") forwarded = true;
      if (path.endsWith("/read")) return Response.redirect(new URL("/forward", req.url), 307);
      return Response.json({
        payload: [path, req.headers.get("x-user-id"), req.headers.get("x-branch")],
      });
    },
  });
  const online = browserConnectivity.isOnline;
  try {
    const request = serviceClient(
      {
        serverUrl: server.url.origin,
        session: async () => {
          issued++;
          return {
            token: "ss_session.qa",
            expiresAt: Date.now() + 60_000,
            userId: "alice",
            branch: "draft",
            cacheScope: "f".repeat(64),
          };
        },
      },
      "pubsub",
    );
    browserConnectivity.isOnline = () => false;
    await expect(request("publish", {})).rejects.toThrow("offline");
    expect(issued).toBe(0);
    browserConnectivity.isOnline = online;
    expect(await request("publish", {}, "room")).toEqual([
      "/api/v1/services/room/pubsub/publish",
      "alice",
      "draft",
    ]);
    await expect(request("read", {})).rejects.toThrow();
    expect(forwarded).toBe(false);
  } finally {
    browserConnectivity.isOnline = online;
    server.stop(true);
  }
});
