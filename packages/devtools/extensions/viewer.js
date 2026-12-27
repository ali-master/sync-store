import { mountDevtools, parseTrace } from "../src/index";
const target = document.getElementById("root");
if (typeof acquireVsCodeApi === "function") {
  const host = acquireVsCodeApi();
  window.addEventListener(
    "message",
    (e) => {
      target.replaceChildren();
      try {
        mountDevtools(parseTrace(e.data), target);
      } catch {
        target.textContent = "Invalid .synctrace file.";
      }
    },
    { once: true },
  );
  host.postMessage("ready");
} else {
  const action = document.getElementById("connect"),
    status = document.getElementById("status");
  let timer, unmount, previous;
  function disconnect() {
    clearInterval(timer);
    timer = undefined;
    unmount?.();
    previous = undefined;
    action.textContent = "Connect to inspected app";
    status.textContent = "Disconnected";
  }
  function poll() {
    if (document.hidden) return;
    chrome.devtools.inspectedWindow.eval("window.__SYNC_STORE_TRACE__?.()", (data, error) => {
      if (!timer) return;
      if (error || typeof data !== "string") {
        disconnect();
        status.textContent = "No trace bridge. Enable exposeToExtension in the app.";
        return;
      }
      if (data === previous) return;
      try {
        const trace = parseTrace(data);
        if (!previous) {
          const listeners = new Set();
          let latest = trace;
          const tools = {
            snapshot: () => latest,
            resources: () => [],
            subscribe(fn) {
              listeners.add(fn);
              return () => listeners.delete(fn);
            },
          };
          unmount = mountDevtools(tools, target);
          update = (next) => {
            latest = next;
            for (const listener of listeners) listener();
          };
        } else update(trace);
        previous = data;
        status.textContent = "Connected · redacted feed";
      } catch {
        disconnect();
        status.textContent = "Invalid session.";
      }
    });
  }
  let update;
  action.onclick = () => {
    if (timer) return disconnect();
    timer = setInterval(poll, 750);
    action.textContent = "Disconnect";
    poll();
  };
}
