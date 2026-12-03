import { expect, test } from "bun:test";
import Fastify from "fastify";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { XWing } from "@hpke/hybridkem-x-wing";
import { registerEncryptedTransport } from "../../src/transport/gateway";
import { admitEncryptedExchange, encryptedExchange } from "../../src/transport/replay";
import {
  HttpTransport,
  TransportMode,
  WebSocketTransport,
  AutoTransport,
} from "../../../../packages/client-sdk/src/advanced";

test("pinned SDK encryption preserves HTTP semantics and rejects unauthenticated messages", async () => {
  const app = Fastify({ trustProxy: ["127.0.0.1"] });
  const dir = await mkdtemp(join(tmpdir(), "sync-store-exchange-"));
  const originalFetch = globalThis.fetch;
  const previousTrust = process.env.TRUSTED_PROXY_CIDRS;
  const kem = new XWing();
  let requests = 0;
  let dispatched = 0;
  let damage: "request" | "response" | undefined;
  let peer = "127.0.0.1";
  const config = {
    serverUrl: "https://api.example.test",
    mode: TransportMode.HTTP,
    userId: "test-user",
    apiKey: "test-credential",
    instanceId: "test-client",
  };
  try {
    process.env.TRUSTED_PROXY_CIDRS = "127.0.0.1";
    const pair = await kem.generateKeyPair();
    const pin = Buffer.from(await kem.serializePublicKey(pair.publicKey)).toString("base64");
    const file = join(dir, "seed");
    await writeFile(file, Buffer.from(await kem.serializePrivateKey(pair.privateKey)));
    await registerEncryptedTransport(app, file);
    app.put("/api/v1/item/private-key", async (req, reply) => {
      dispatched++;
      expect(req.headers["x-api-key"]).toBe(config.apiKey);
      expect(req.headers["idempotency-key"]).toBe("fixture-id");
      expect(req.headers["x-user-id"]).toBe(config.userId);
      expect(req.ip).toBe("192.0.2.1");
      expect(req.protocol).toBe("https");
      expect(req.body).toEqual({ value: "private-value" });
      expect(encryptedExchange.getStore()?.sentAt).toBeGreaterThan(0);
      return reply.code(201).send({ stored: "private-response" });
    });
    globalThis.fetch = (async (input, init) => {
      requests++;
      expect(input).toBe("https://api.example.test/api/v1/transport/exchange");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBeNull();
      const body = Buffer.from(await new Response(init?.body).arrayBuffer());
      for (const secret of [config.apiKey, config.userId, "private-key", "private-value"]) {
        expect(body.includes(secret)).toBe(false);
      }
      if (damage === "request") body[body.length - 1] ^= 1;
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/transport/exchange",
        remoteAddress: peer,
        headers: {
          "content-type": headers.get("content-type")!,
          "x-forwarded-proto": "https",
          "x-forwarded-for": "192.0.2.1",
        },
        payload: body,
      });
      const packet = Buffer.from(response.rawPayload);
      expect(packet.includes("private-response")).toBe(false);
      if (damage === "response") packet[packet.length - 1] ^= 1;
      return new Response(new Uint8Array(packet), {
        status: response.statusCode,
        headers: { "content-type": String(response.headers["content-type"] ?? "") },
      });
    }) as typeof fetch;
    const transport = new HttpTransport({ ...config, postQuantumPublicKey: pin });
    const set = () =>
      transport.setItem(
        "private-key",
        "private-value",
        undefined,
        undefined,
        undefined,
        "fixture-id",
      );
    expect(await set()).toMatchObject({
      success: true,
      data: { stored: "private-response" },
      metadata: { status: 201 },
    });
    damage = "response";
    expect((await set()).success).toBe(false);
    damage = "request";
    expect((await set()).success).toBe(false);
    damage = undefined;
    peer = "192.0.2.44";
    expect((await set()).success).toBe(false);
    peer = "127.0.0.1";
    const otherPin = Buffer.from(
      await kem.serializePublicKey((await kem.generateKeyPair()).publicKey),
    ).toString("base64");
    const wrong = new HttpTransport({ ...config, postQuantumPublicKey: otherPin });
    expect((await wrong.getItem("private-key")).success).toBe(false);
    expect(dispatched).toBe(2);
    expect(requests).toBe(5);
    expect(
      () =>
        new HttpTransport({
          ...config,
          serverUrl: "http://example.test",
          postQuantumPublicKey: pin,
        }),
    ).toThrow();
    expect(() => new WebSocketTransport({ ...config, postQuantumPublicKey: pin })).toThrow();
    expect(() => new AutoTransport({ ...config, postQuantumPublicKey: pin })).toThrow();
  } finally {
    globalThis.fetch = originalFetch;
    if (previousTrust === undefined) delete process.env.TRUSTED_PROXY_CIDRS;
    else process.env.TRUSTED_PROXY_CIDRS = previousTrust;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("encrypted exchanges reject stale or future timestamps before claiming a replay receipt", async () => {
  const unusedDb = {} as import("mongodb").Db;
  for (const sentAt of [Date.now() - 301_000, Date.now() + 301_000, NaN]) {
    await expect(admitEncryptedExchange(unusedDb, { digest: "fixture", sentAt })).rejects.toThrow(
      "five-minute window",
    );
  }
});
