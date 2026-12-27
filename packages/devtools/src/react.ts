import { attach, type Setup } from "./adapters";
export function useSyncDevtools(
  useEffect: (effect: () => () => void, deps: readonly unknown[]) => void,
  setup: Setup,
) {
  useEffect(() => attach(setup), [setup.clients, setup.target, setup.capture, setup.panel]);
}
