import { serviceBase } from "./services";
import { acquireBrowserSession, validateBrowserSession } from "./core/delegated-session";
import { browserConnectivity } from "./core/network-manager";
import { SyncStore } from "./remote-storage";
import type { BrowserSession, ChangeEvent } from "./types";

type Options = { serverUrl: string; session: (signal?: AbortSignal) => Promise<BrowserSession> };
type Message = {
  id: number;
  method: "get" | "set" | "remove" | "close" | "join";
  key: string;
  value?: unknown;
};

/** Call once in a same-origin module SharedWorker. Credentials stay inside the worker. */
export function serveSharedTabs(options: Options) {
  const ports = new Set<MessagePort>();
  let connection: ReturnType<typeof SyncStore.connect> | undefined;
  async function connect(scope: string) {
    const base = serviceBase(options.serverUrl);
    const first = await acquireBrowserSession(options.session, browserConnectivity);
    validateBrowserSession(first);
    if (first.cacheScope !== scope) throw new Error("Session scope changed");
    const policy = await fetch(base + "/tabs/policy", {
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
      headers: {
        "x-api-key": first.token,
        "x-instance-id": crypto.randomUUID(),
        "x-user-id": first.userId,
        "x-branch": first.branch,
      },
    });
    if (!policy.ok || !(await policy.json()).payload?.enabled)
      throw new Error("Shared tabs disabled");
    let initial = true;
    const result = await SyncStore.connect({
      serverUrl: options.serverUrl,
      mode: "websocket",
      session: async (signal) => {
        if (initial) {
          initial = false;
          return first;
        }
        return options.session(signal);
      },
    });
    result.storage.on("change", (change) => {
      for (const port of ports) port.postMessage({ change });
    });
    return result;
  }
  self.addEventListener("connect", (event) => {
    const port = (event as MessageEvent).ports[0];
    let joined = false;
    port.onmessage = async ({ data }: MessageEvent<Message>) => {
      const { id, method, key, value } = data;
      try {
        if (method === "join") {
          if (key !== (self as unknown as { name: string }).name)
            throw new Error("Invalid tab scope");
          connection ??= connect(key).catch((error) => {
            connection = undefined;
            throw error;
          });
          await connection;
          ports.add(port);
          joined = true;
        }
        if (!joined || !connection) throw new Error("Join the shared session first");
        const { storage } = await connection;
        let result: unknown;
        switch (method) {
          case "get":
            result = storage.getItem(key);
            break;
          case "set":
            await storage.setItem(key, value);
            break;
          case "remove":
            await storage.removeItem(key);
            break;
          case "close":
            ports.delete(port);
            joined = false;
            if (!ports.size) {
              connection = undefined;
              storage.destroy();
            }
            break;
        }
        port.postMessage({ id, result });
        if (method === "close") port.close();
      } catch (error) {
        port.postMessage({
          id,
          error: error instanceof Error ? error.message : "Shared operation failed",
        });
      }
    };
  });
}

/** Join a worker named for the server-issued cache scope. Close all tabs on logout. */
export async function connectSharedTabs(
  workerUrl: URL,
  cacheScope: string,
  onChange: (change: ChangeEvent) => void,
) {
  if (!/^[a-f0-9]{64}$/.test(cacheScope)) throw new Error("Invalid cache scope");
  const worker = new SharedWorker(workerUrl, { type: "module", name: cacheScope });
  const port = worker.port;
  let sequence = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  port.onmessage = ({ data }) => {
    if (data.change) {
      onChange(data.change);
      return;
    }
    const call = pending.get(data.id);
    if (data.error) call?.reject(new Error(data.error));
    else call?.resolve(data.result);
  };
  worker.onerror = () => {
    for (const call of pending.values()) call.reject(new Error("Shared worker failed"));
  };
  function request(method: Message["method"], key = "", value?: unknown) {
    const id = ++sequence;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(
        () => pending.get(id)?.reject(new Error("Shared tab request timed out")),
        30000,
      );
      const cleanup = () => {
        clearTimeout(timer);
        pending.delete(id);
      };
      pending.set(id, {
        resolve: (value) => {
          cleanup();
          resolve(value);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      try {
        port.postMessage({ id, method, key, value });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }
  try {
    await request("join", cacheScope);
  } catch (error) {
    port.close();
    throw error;
  }
  return {
    getItem: (key: string) => request("get", key),
    setItem: (key: string, value: unknown) => request("set", key, value),
    removeItem: (key: string) => request("remove", key),
    close: () => request("close").finally(() => port.close()),
  };
}
