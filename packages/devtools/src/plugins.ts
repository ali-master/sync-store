import type { Trace } from "./model";
export interface DevtoolsPlugin {
  name: string;
  mount(target: HTMLElement, trace: Trace, cursor: number): void | (() => void);
}
export function definePlugin(plugin: DevtoolsPlugin) {
  if (!plugin.name.trim() || typeof plugin.mount !== "function")
    throw new TypeError("Invalid DevTools plugin");
  return plugin;
}
