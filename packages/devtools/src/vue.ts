import { attach, type Setup } from "./adapters";
export function useSyncDevtools(
  lifecycle: { onMounted: (fn: () => void) => void; onUnmounted: (fn: () => void) => void },
  setup: Setup,
) {
  let dispose: (() => void) | undefined;
  lifecycle.onMounted(() => {
    dispose = attach(setup);
  });
  lifecycle.onUnmounted(() => dispose?.());
}
