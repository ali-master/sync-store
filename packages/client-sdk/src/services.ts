import { acquireBrowserSession, validateBrowserSession } from "./core/delegated-session";
import { browserConnectivity } from "./core/network-manager";
import type { BrowserSession } from "./types";
export type ServiceOptions = {
  serverUrl: string;
  namespace?: string;
  postQuantumPublicKey?: string;
} & ({ apiKey: string } | { session: (signal?: AbortSignal) => Promise<BrowserSession> });

/** Use a delegated browser session or a server-only key for explicitly scoped services. */
export function serviceBase(serverUrl: string) {
  const url = new URL(serverUrl);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid service origin");
  return url.origin + (url.pathname.replace(/\/$/, "") || "/api/v1");
}
export function serviceClient(options: ServiceOptions, service: string) {
  const base = serviceBase(options.serverUrl);
  const pin = options.postQuantumPublicKey;
  if (pin !== undefined && (!base.startsWith("https://") || !pin))
    throw new TypeError("Pinned transport requires HTTPS and a public key");
  if ("session" in options === "apiKey" in options)
    throw new TypeError("Choose one credential provider");
  let encrypted:
    Promise<ReturnType<typeof import("./transport/post-quantum").createEncryptedFetch>> | undefined;
  const instance = crypto.randomUUID();
  return async function request<T>(
    action: string,
    body: unknown,
    namespace = options.namespace ?? "default",
  ): Promise<T> {
    if (
      typeof namespace !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(namespace) ||
      ![action, service].every((s) => /^[a-z-]+$/.test(s))
    )
      throw new Error("Invalid service route");
    if (!browserConnectivity.isOnline()) throw new Error("Network is offline");
    const session =
      "session" in options
        ? await acquireBrowserSession(options.session, browserConnectivity)
        : undefined;
    if ("session" in options) validateBrowserSession(session!);
    const token = "apiKey" in options ? options.apiKey : session?.token;
    if (!token) throw new Error("Missing credentials");
    const path = "/services/" + namespace + "/" + service + "/" + action;
    const init: RequestInit = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-instance-id": instance,
        "x-user-id": session?.userId ?? "server",
        "x-branch": session?.branch ?? "main",
        "x-api-key": token,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
    };
    let response: Response;
    if (pin !== undefined) {
      encrypted ??= import("./transport/post-quantum").then(({ createEncryptedFetch }) =>
        createEncryptedFetch(base, pin),
      );
      response = await (await encrypted)(path, init);
    } else response = await fetch(base + path, init);
    if (!response.ok) throw new Error("Service request failed (" + response.status + ")");
    return (await response.json()).payload;
  };
}
