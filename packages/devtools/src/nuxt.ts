import { attach, type Setup } from "./adapters";
export function syncDevtoolsPlugin(setup: Setup) {
  return (app: {
    hook: (event: "app:mounted", fn: () => void) => void;
    vueApp: { onUnmount: (fn: () => void) => void };
  }) => {
    app.hook("app:mounted", () => app.vueApp.onUnmount(attach(setup)));
  };
}
