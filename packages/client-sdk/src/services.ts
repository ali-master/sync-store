import type { BrowserSession } from "./types";
export type ServiceOptions = { serverUrl: string; namespace?: string } & (
  { apiKey: string } | { session: () => Promise<BrowserSession> }
);

/** Use a delegated browser session or a server-only key for explicitly scoped services. */
export function serviceClient(options: ServiceOptions, service: string) {
  const url = new URL(options.serverUrl);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid service origin");
  const base = url.origin + (url.pathname.replace(/\/$/, "") || "/api/v1");
  const instance = crypto.randomUUID();
  return async function request<T>(
    action: string,
    body: unknown,
    namespace = options.namespace ?? "default",
  ): Promise<T> {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(namespace) ||
      ![action, service].every((s) => /^[a-z-]+$/.test(s))
    )
      throw new Error("Invalid service route");
    if (typeof navigator !== "undefined" && navigator.onLine === false)
      throw new Error("Network is offline");
    const session = "session" in options ? await options.session() : undefined;
    const token = "apiKey" in options ? options.apiKey : session?.token;
    if (!token) throw new Error("Missing credentials");
    const response = await fetch(base + "/services/" + namespace + "/" + service + "/" + action, {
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
    });
    if (!response.ok) throw new Error("Service request failed (" + response.status + ")");
    return (await response.json()).payload;
  };
}
