/** Keep the selected revision in view without reordering cached history. */
export function graphWindow<T extends { version: number }>(commits: T[], version: number) {
  const index = commits.findIndex((c) => c.version === version);
  const start = index < 12 ? 0 : Math.min(index - 5, Math.max(0, commits.length - 12));
  return commits.slice(start, start + 12).reverse();
}
