import { attach, type Setup } from "./adapters";
export function attachVite(hot: { dispose: (fn: () => void) => void } | undefined, setup: Setup) {
  if (!hot) return;
  const dispose = attach(setup);
  hot.dispose(dispose);
  return dispose;
}
