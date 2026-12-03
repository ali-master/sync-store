import type { ConnectivitySignal } from "../types";

/** Browsers expose a useful negative connectivity signal; runtimes without it can attempt I/O. */
export const browserConnectivity: ConnectivitySignal = {
  isOnline: () => globalThis.navigator?.onLine !== false,
  subscribe(listener) {
    const target = typeof window === "undefined" ? undefined : window;
    const online = () => listener(true);
    const offline = () => listener(false);
    target?.addEventListener("online", online);
    target?.addEventListener("offline", offline);
    return () => {
      target?.removeEventListener("online", online);
      target?.removeEventListener("offline", offline);
    };
  },
};
