import { createDevtools, type CaptureOptions } from "./recorder";
import { mountDevtools } from "./panel";
import type { PanelOptions } from "./studio";

export type Setup = {
  clients: Parameters<typeof createDevtools>[0];
  target?: HTMLElement;
  capture?: CaptureOptions;
  panel?: PanelOptions;
};
export function attach({ clients, target, capture, panel }: Setup) {
  const tools = createDevtools(clients, capture);
  try {
    const unmount = mountDevtools(tools, target, panel);
    return () => {
      unmount();
      tools.dispose();
    };
  } catch (error) {
    tools.dispose();
    throw error;
  }
}
