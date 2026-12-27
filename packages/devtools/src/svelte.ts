import { attach, type Setup } from "./adapters";
export function useSyncDevtools(onMount: (fn: () => () => void) => void, setup: Setup) {
  onMount(() => attach(setup));
}
