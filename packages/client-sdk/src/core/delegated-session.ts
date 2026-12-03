import type { BrowserSession, ConnectivitySignal } from "../types";

/** Stop waiting immediately when offline, even if an application provider ignores its signal. */
export function acquireBrowserSession(
  provider: (signal?: AbortSignal) => Promise<BrowserSession>,
  connectivity: ConnectivitySignal,
) {
  const abort = new AbortController();
  let stop: (() => void) | undefined;
  return new Promise<BrowserSession>((resolve, reject) => {
    const offline = () => {
      const error = new Error("Network is offline");
      abort.abort(error);
      reject(error);
    };
    stop = connectivity.subscribe((online) => {
      if (!online) offline();
    });
    if (!connectivity.isOnline() || abort.signal.aborted) {
      offline();
      return;
    }
    provider(abort.signal).then((session) => {
      if (!connectivity.isOnline()) offline();
      else resolve(session);
    }, reject);
  }).finally(() => stop?.());
}

export function validateBrowserSession(session: BrowserSession) {
  if (
    !session?.token?.startsWith("ss_session.") ||
    !Number.isFinite(session.expiresAt) ||
    session.expiresAt <= Date.now() ||
    !session.userId ||
    !session.branch ||
    !/^[a-f0-9]{64}$/.test(session.cacheScope)
  )
    throw new Error("Invalid or expired browser session");
}

/** Keep credentials in memory and bind every renewal to the first authorized cache scope. */
export class DelegatedSession {
  #session: BrowserSession;
  private renewal?: Promise<string>;
  private timer?: ReturnType<typeof setTimeout>;
  private abort?: AbortController;
  private active = false;
  private blocked = false;
  private refreshAt: number;

  constructor(
    initial: BrowserSession,
    private provider: (signal?: AbortSignal) => Promise<BrowserSession>,
    private changed: () => void,
    private failed: (error: unknown, scopeChanged?: boolean) => void,
  ) {
    this.#session = { ...initial };
    this.refreshAt = this.refreshTime();
  }

  get expiresAt() {
    return this.#session.expiresAt;
  }

  private refreshTime() {
    const remaining = this.expiresAt - Date.now();
    return this.expiresAt - Math.min(60_000, Math.floor(remaining / 4));
  }

  start() {
    this.active = true;
    this.schedule(Math.max(0, this.refreshAt - Date.now()));
  }

  stop() {
    this.active = false;
    clearTimeout(this.timer);
    this.abort?.abort();
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    if (!this.active || this.blocked) return;
    this.timer = setTimeout(() => {
      void this.renew().catch((error) => {
        if (!this.active) return;
        this.failed(error);
        this.schedule(5000);
      });
    }, delay);
    this.timer.unref?.();
  }

  async token() {
    if (this.blocked)
      throw new Error("Browser session scope changed; reconnect as the new identity");
    if (this.renewal) return this.renewal;
    return Date.now() >= this.refreshAt ? this.renew() : this.#session.token;
  }

  renew(rejected?: string): Promise<string> {
    if (!this.active || this.blocked)
      return Promise.reject(new Error("Browser session renewal unavailable"));
    if (this.renewal) return this.renewal;
    if (rejected && rejected !== this.#session.token) return Promise.resolve(this.#session.token);
    const abort = (this.abort = new AbortController());
    this.renewal = Promise.resolve()
      .then(() => {
        abort.signal.throwIfAborted();
        return this.provider(abort.signal);
      })
      .then((next) => {
        abort.signal.throwIfAborted();
        validateBrowserSession(next);
        const old = this.#session;
        if (
          next.cacheScope !== old.cacheScope ||
          next.userId !== old.userId ||
          next.branch !== old.branch
        ) {
          this.blocked = true;
          this.stop();
          const error = new Error("Browser session scope changed; reconnect as the new identity");
          this.failed(error, true);
          throw error;
        }
        if (
          next.token === old.token &&
          next.expiresAt <= old.expiresAt &&
          Date.now() >= this.refreshAt
        )
          throw new Error("Session provider returned the expiring credential");
        this.#session = { ...next };
        this.refreshAt = this.refreshTime();
        this.schedule(Math.max(1, this.refreshAt - Date.now()));
        if (next.token !== old.token) this.changed();
        return next.token;
      })
      .finally(() => {
        this.renewal = undefined;
      });
    return this.renewal;
  }
}
