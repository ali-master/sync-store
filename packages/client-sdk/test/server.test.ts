import { expect, spyOn, test } from "bun:test";
import { inspect } from "node:util";
import { Aes256Gcm, HkdfSha256 } from "@hpke/core";
import { XWing } from "@hpke/hybridkem-x-wing";
import { createOhttpGateway, createOhttpGatewayHandler, createStandardEncoding } from "@hpke/ohttp";
import { ServerStorageClient, ServerStorageError } from "../src/server";

const route = "/kv/catalog/keys/product";
const secret = "test-backend-credential";
const options = { apiKey: secret, serverUrl: "https://api.example.test" };

test("backend credentials stay private and require a secure origin", () => {
  const client = new ServerStorageClient(options);
  expect(JSON.stringify(client)).not.toContain(secret);
  expect(inspect(client, { showHidden: true })).not.toContain(secret);
  expect(Object.values(client)).not.toContain(secret);
  for (const serverUrl of [
    "http://api.example.test",
    "https://user:pass@api.example.test",
    "https://api.example.test?key=a",
    "https://api.example.test/#unsafe",
  ]) {
    expect(() => new ServerStorageClient({ ...options, serverUrl })).toThrow();
  }
  for (const apiKey of ["", "  ", "x\r\nheader"]) {
    expect(() => new ServerStorageClient({ ...options, apiKey })).toThrow();
  }
  for (const timeoutMs of [0, NaN, 300001]) {
    expect(() => new ServerStorageClient({ ...options, timeoutMs })).toThrow();
  }
  expect(() => new ServerStorageClient({ ...options, postQuantumPublicKey: "" })).toThrow();
  expect(
    () =>
      new ServerStorageClient({
        ...options,
        serverUrl: "http://localhost",
        postQuantumPublicKey: "test",
      }),
  ).toThrow();
});

test("server requests preserve envelopes and reject invalid paths, redirects, values and timeouts", async () => {
  const calls: string[] = [];
  const identities = new Set<string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname, search } = new URL(request.url);
      calls.push(pathname + search);
      expect(request.headers.get("x-api-key")).toBe(secret);
      expect(request.headers.get("x-user-id")).toBe("server-storage");
      identities.add(request.headers.get("x-instance-id")!);
      if (pathname.endsWith("/redirect"))
        return Response.redirect(new URL("/sink", request.url), 307);
      if (pathname.endsWith("/slow")) await Bun.sleep(200);
      if (pathname.endsWith("/broken")) return Response.json({ wrong: true });
      if (pathname.endsWith("/denied"))
        return Response.json({ detail: "Read permission required" }, { status: 403 });
      return Response.json({ payload: request.method === "PUT" ? await request.json() : false });
    },
  });
  try {
    const config = { ...options, serverUrl: server.url.origin + "/api/v1/" };
    const client = new ServerStorageClient(config);
    expect(await client.request("GET", route)).toBe(false);
    expect(await client.request("PUT", route, { value: null })).toEqual({ value: null });
    expect(identities.size).toBe(1);
    for (const invalid of [
      "https://example.test",
      "/admin/keys",
      "/kv/x/../../admin",
      "/kv/%2e%2e/admin",
      route + "#frag",
    ]) {
      await expect(client.request("GET", invalid)).rejects.toThrow("path");
    }
    await expect(client.request("PUT", route, { value: undefined })).rejects.toThrow();
    expect(calls).toHaveLength(2);
    await expect(client.request("GET", route + "/broken")).rejects.toThrow(
      "Invalid storage API response",
    );
    const denied = await client.request("DELETE", route + "/denied").catch((error) => error);
    expect(denied).toBeInstanceOf(ServerStorageError);
    expect(denied).toMatchObject({ status: 403, message: "Read permission required" });
    await expect(client.request("GET", route + "/redirect")).rejects.toThrow();
    expect(calls).not.toContain("/sink");
    const timed = new ServerStorageClient({ ...config, timeoutMs: 20 });
    await expect(timed.request("GET", route + "/slow")).rejects.toThrow();
  } finally {
    server.stop(true);
  }
});

test("the pinned backend client sends only encrypted envelopes and fails closed on relay errors", async () => {
  const kem = new XWing();
  const pair = await kem.generateKeyPair();
  const pin = Buffer.from(await kem.serializePublicKey(pair.publicKey)).toString("base64");
  const gateway = createOhttpGateway({
    kem,
    ...pair,
    keyId: 1,
    encoding: createStandardEncoding(),
    kdfAeadPairs: [{ kdf: new HkdfSha256(), aead: new Aes256Gcm() }],
  });
  const forward = createOhttpGatewayHandler({
    gateway,
    async forward(request) {
      expect(new URL(request.url).pathname).toBe("/api/v1" + route);
      expect(request.headers.get("x-api-key")).toBe(secret);
      expect(request.headers.get("x-user-id")).toBe("server-storage");
      expect(await request.json()).toEqual({ value: "private-payload" });
      return Response.json({ payload: "confirmed" });
    },
  });
  let rejectRelay = false;
  const relay = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const outer = new Request(input, init);
    expect(outer.url).toBe(options.serverUrl + "/api/v1/transport/exchange");
    expect(outer.headers.get("x-api-key")).toBeNull();
    expect(outer.headers.get("x-user-id")).toBeNull();
    expect(outer.redirect).toBe("error");
    const bytes = Buffer.from(await outer.clone().arrayBuffer());
    for (const value of [secret, "private-payload", route])
      expect(bytes.includes(value)).toBe(false);
    return rejectRelay ? new Response(null, { status: 503 }) : forward(outer);
  });
  try {
    const client = new ServerStorageClient({ ...options, postQuantumPublicKey: pin });
    expect(await client.request("PUT", route, { value: "private-payload" })).toBe("confirmed");
    rejectRelay = true;
    await expect(client.request("PUT", route, { value: "private-payload" })).rejects.toThrow();
    const invalid = new ServerStorageClient({ ...options, postQuantumPublicKey: "AA==" });
    await expect(invalid.request("GET", route)).rejects.toThrow("X-Wing public key");
    expect(relay).toHaveBeenCalledTimes(2);
  } finally {
    relay.mockRestore();
  }
});

test("administrator credentials can only target explicit service operations", async () => {
  const client = new ServerStorageClient(options);
  const relay = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    expect(String(url)).toBe(
      "https://api.example.test/api/v1/admin/services/default/permissions/show",
    );
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer " + secret);
    expect(new Headers(init?.headers).has("x-api-key")).toBe(false);
    return Response.json({ payload: { version: 0 } });
  });
  try {
    await expect(
      client.request("POST", "/admin/services/default/permissions/show", {}),
    ).rejects.toThrow();
    for (const path of ["..", "a/b", "a?token", "%2f"])
      await expect(client.adminService(path, "permissions", "show", {})).rejects.toThrow();
    expect(await client.adminService("default", "permissions", "show", {})).toEqual({ version: 0 });
    expect(relay).toHaveBeenCalledTimes(1);
  } finally {
    relay.mockRestore();
  }
});

test("session delegation validates header identity and preserves the authenticated branch", async () => {
  const client = new ServerStorageClient(options);
  const relay = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    expect(String(url)).toEndWith("/api/v1/client-sessions");
    const headers = new Headers(init?.headers);
    expect(headers.get("x-user-id")).toBe("u1");
    expect(headers.get("x-branch")).toBe("preview");
    return Response.json({ payload: { token: "delegated" } });
  });
  try {
    await expect(client.clientSession("forged\nheader")).rejects.toThrow();
    await expect(client.clientSession("u1", "../x")).rejects.toThrow();
    expect((await client.clientSession("u1", "preview")).token).toBe("delegated");
  } finally {
    relay.mockRestore();
  }
});

test("mutual TLS options stay private and cannot disable server validation", async () => {
  const mutualTls = {
    key: "private-test-key",
    cert: "client",
    ca: "local",
    rejectUnauthorized: false,
  };
  expect(
    () => new ServerStorageClient({ ...options, mutualTls, serverUrl: "http://localhost" }),
  ).toThrow();
  expect(
    () => new ServerStorageClient({ ...options, mutualTls, postQuantumPublicKey: "pinned" }),
  ).toThrow();
  const client = new ServerStorageClient({ ...options, mutualTls });
  expect(inspect(client, { showHidden: true })).not.toContain(mutualTls.key);
  const relay = spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    expect((init as any).tls.rejectUnauthorized).toBe(true);
    return Response.json({ payload: {} });
  });
  try {
    await client.request("GET", route);
  } finally {
    relay.mockRestore();
  }
});
