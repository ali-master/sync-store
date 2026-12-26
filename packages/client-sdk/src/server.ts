import { randomUUID } from "node:crypto";
import { assertJson } from "./utils/json";

export interface ServerStorageOptions {
  /** HTTPS origin or versioned API base path. HTTP is accepted only on loopback. */
  serverUrl: string;
  apiKey: string;
  postQuantumPublicKey?: string;
  timeoutMs?: number;
  /** PEM credentials for Bun's direct HTTPS transport. */
  mutualTls?: { cert: string; key: string; ca: string };
}

export class ServerStorageError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ServerStorageError";
  }
}

/** Shared Node/Bun transport for the server storage packages. */
export class ServerStorageClient {
  private readonly base: string;
  readonly #apiKey: string;
  readonly #tls?: ServerStorageOptions["mutualTls"];
  private readonly pin?: string;
  private readonly timeout: number;
  private readonly instanceId = randomUUID();
  private encrypted?: Promise<
    ReturnType<typeof import("./transport/post-quantum").createEncryptedFetch>
  >;

  constructor(options: ServerStorageOptions) {
    const url = new URL(options.serverUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new TypeError("Use an HTTPS API URL, or HTTP on loopback for local development");
    if (
      typeof options.apiKey !== "string" ||
      !options.apiKey.trim() ||
      /[\r\n]/.test(options.apiKey)
    )
      throw new TypeError("A backend API key is required");
    this.base = url.origin + (url.pathname.replace(/\/$/, "") || "/api/v1");
    if (options.mutualTls) {
      const { ca, cert, key } = options.mutualTls;
      if (
        url.protocol !== "https:" ||
        !process.versions.bun ||
        options.postQuantumPublicKey !== undefined ||
        ![ca, cert, key].every((v) => typeof v === "string" && v.trim())
      )
        throw new TypeError("Mutual TLS requires Bun, PEM credentials and direct HTTPS");
      this.#tls = { ca, cert, key };
    }
    this.#apiKey = options.apiKey;
    this.pin = options.postQuantumPublicKey;
    if (this.pin !== undefined && (url.protocol !== "https:" || !this.pin))
      throw new TypeError("Pinned transport requires HTTPS and a public key");
    this.timeout = options.timeoutMs ?? 10_000;
    if (!Number.isSafeInteger(this.timeout) || this.timeout < 1 || this.timeout > 300_000)
      throw new RangeError("timeoutMs must be between 1 and 300000");
  }

  async request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<T> {
    return this.#send(method, path, body, idempotencyKey, false);
  }

  /** Send a privileged operation only to an exact catalog route. */
  async adminService<T>(
    namespace: string,
    service: string,
    action: string,
    body: unknown,
  ): Promise<T> {
    if (
      ![namespace, service, action].every(
        (part) => typeof part === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(part),
      )
    )
      throw new TypeError("Invalid service path");
    return this.#send(
      "POST",
      "/admin/services/" + namespace + "/" + service + "/" + action,
      body,
      undefined,
      true,
    );
  }

  /** Delegate only the identity authenticated by the application server. */
  async clientSession(userId: string, branch = "main") {
    if (
      typeof userId !== "string" ||
      !/^\S{1,128}$/.test(userId) ||
      /[^\x21-\x7e]/.test(userId) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,79}$/.test(branch) ||
      branch.includes("..") ||
      branch.includes("//") ||
      branch.endsWith("/")
    )
      throw new TypeError("Invalid user ID or branch");
    return this.#send<import("./types").BrowserSession>(
      "POST",
      "/client-sessions",
      {},
      undefined,
      false,
      { userId, branch },
    );
  }

  async #send<T>(
    method: string,
    path: string,
    body: unknown,
    idempotencyKey: string | undefined,
    admin: boolean,
    identity?: { userId: string; branch: string },
  ): Promise<T> {
    const url = new URL(this.base + path);
    if (
      (!admin && !identity && !/^\/(?:services|kv|queues|durable-objects)\//.test(path)) ||
      url.href !== this.base + path ||
      url.hash
    )
      throw new TypeError("Invalid backend storage path");
    if (body !== undefined) assertJson(body);
    const headers: Record<string, string> = {
      ...(admin ? { authorization: "Bearer " + this.#apiKey } : { "x-api-key": this.#apiKey }),
      "x-user-id": identity?.userId ?? "server-storage",
      ...(identity ? { "x-branch": identity.branch } : {}),
      "x-instance-id": this.instanceId,
      accept: "application/json",
    };
    if (idempotencyKey !== undefined) {
      if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey))
        throw new TypeError("Invalid Idempotency-Key");
      headers["idempotency-key"] = idempotencyKey;
    }
    if (body !== undefined) headers["content-type"] = "application/json";
    const init: RequestInit = {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(this.timeout),
      ...(this.#tls ? { tls: { ...this.#tls, rejectUnauthorized: true } } : {}),
    };
    let response: Response;
    if (this.pin !== undefined) {
      const pin = this.pin;
      this.encrypted ??= import("./transport/post-quantum").then(({ createEncryptedFetch }) =>
        createEncryptedFetch(this.base, pin),
      );
      response = await (await this.encrypted)(path, init);
    } else {
      response = await fetch(url, init);
    }
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      const detail = problem?.detail ?? problem?.message;
      throw new ServerStorageError(
        response.status,
        typeof detail === "string" ? detail : `Storage request failed (HTTP ${response.status})`,
      );
    }
    const result = await response.json();
    if (result === null || typeof result !== "object" || !Object.hasOwn(result, "payload"))
      throw new Error("Invalid storage API response");
    return result.payload as T;
  }
}
