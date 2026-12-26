import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Aes256Gcm, HkdfSha256 } from "@hpke/core";
import { XWing } from "@hpke/hybridkem-x-wing";
import type { FastifyInstance, FastifyRequest, HTTPMethods } from "fastify";
import type { TLSSocket } from "node:tls";
import { socketProxyIdentity } from "../trusted-proxy";
import { encryptedExchange } from "./replay";

// The encapsulated origin is a protocol constant. Dispatch only to local sync routes.
const targetOrigin = "https://sync-store.invalid";
const syncRoute =
  /^\/api\/v1\/(?:services\/|kv\/|queues\/|durable-objects\/|item\/|history\/|versioning\/|conflicts\/|(?:items|keys|clear|changes)$)/;
const innerHeaders = ["x-api-key", "x-user-id", "x-instance-id", "x-branch", "idempotency-key"];
const peerHeaders = [
  "host",
  "user-agent",
  "origin",
  "referer",
  "x-forwarded-for",
  "x-forwarded-proto",
];

async function dispatch(
  app: FastifyInstance,
  outer: FastifyRequest,
  inner: Request,
  digest: string,
) {
  const target = new URL(inner.url);
  if (
    target.origin !== targetOrigin ||
    !syncRoute.test(target.pathname) ||
    !["GET", "POST", "PUT", "DELETE"].includes(inner.method)
  )
    return new Response(null, { status: 403 });
  const headers: Record<string, string> = {};
  for (const name of innerHeaders) {
    const value = inner.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  // Security policies use the observed client and immediate TLS proxy, never inner forwarding headers.
  for (const name of peerHeaders) {
    const value = outer.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  const bytes = Buffer.from(await inner.arrayBuffer());
  if (bytes.length > 1024 * 1024) return new Response(null, { status: 413 });
  if (bytes.length) headers["content-type"] = "application/json";
  // Fastify inject is lazy. Await it inside this context so the API guard sees the replay receipt.
  const result = await encryptedExchange.run(
    { digest, sentAt: Number(inner.headers.get("x-sync-sent-at")) },
    async () =>
      await app.inject({
        method: inner.method as HTTPMethods,
        url: target.pathname + target.search,
        headers,
        remoteAddress: outer.raw.socket.remoteAddress,
        ...(bytes.length ? { payload: bytes } : {}),
      }),
  );
  return new Response(
    result.statusCode === 204 || result.statusCode === 304
      ? null
      : new Uint8Array(result.rawPayload),
    {
      status: result.statusCode,
      headers: { "content-type": String(result.headers["content-type"] ?? "application/json") },
    },
  );
}

export async function registerEncryptedTransport(app: FastifyInstance, keyFile: string) {
  const { createOhttpGateway, createOhttpGatewayHandler, createStandardEncoding } =
    await import("@hpke/ohttp");
  const kem = new XWing();
  const seed = await readFile(keyFile);
  // generateKeyPairDerand derives the X-Wing public key from the serialized 32-byte private seed.
  let pair: Awaited<ReturnType<XWing["generateKeyPair"]>>;
  try {
    pair = await kem.generateKeyPairDerand(new Uint8Array(seed));
  } finally {
    seed.fill(0);
  }
  const gateway = createOhttpGateway({
    keyId: 1,
    kem,
    ...pair,
    kdfAeadPairs: [{ kdf: new HkdfSha256(), aead: new Aes256Gcm() }],
    encoding: createStandardEncoding(),
  });
  const mediaType = gateway.encoding.requestContentType;
  app.addContentTypeParser(mediaType, { parseAs: "buffer" }, (_request, body, done) =>
    done(null, body),
  );
  app.post<{ Body: Buffer }>(
    "/api/v1/transport/exchange",
    { bodyLimit: 1024 * 1024 + 16 * 1024 },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (request.headers["content-type"] !== mediaType || !Buffer.isBuffer(request.body))
        return reply.code(415).send();
      const peer = request.raw.socket;
      if (
        !peer.remoteAddress ||
        socketProxyIdentity(
          peer.remoteAddress,
          (peer as TLSSocket).encrypted === true,
          request.headers,
        ).protocol !== "https"
      )
        return reply.code(403).send();
      const digest = createHash("sha256").update(request.body).digest("hex");
      const handle = createOhttpGatewayHandler({
        gateway,
        forward: (inner) => dispatch(app, request, inner, digest),
      });
      const response = await handle(
        new Request(targetOrigin, {
          method: "POST",
          headers: { "content-type": mediaType },
          body: new Uint8Array(request.body),
        }),
      );
      reply.code(response.status);
      const type = response.headers.get("content-type");
      if (type) reply.type(type);
      return reply.send(Buffer.from(await response.arrayBuffer()));
    },
  );
}
