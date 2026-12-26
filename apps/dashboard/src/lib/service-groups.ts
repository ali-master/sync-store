export const groups = [
  {
    title: "Identity & access",
    services: ["permissions", "identity", "secrets", "workload-identity", "audit"],
  },
  { title: "Infrastructure", services: ["regions", "edge", "transactions", "workflows", "cdc"] },
  { title: "Data", services: ["database", "search", "vector", "version-control", "governance"] },
  { title: "Reliability", services: ["telemetry", "resilience", "incidents", "chaos", "backup"] },
  { title: "Developer tools", services: ["cli", "infra", "emulator", "languages", "frameworks"] },
  {
    title: "Agents & operations",
    services: ["memory", "mcp-gateway", "capacity", "plugin-sdk", "experiments"],
  },
];
export const groupFor = (name: string) => groups.find((g) => g.services.includes(name));
export function matchesService(name: string, search: string) {
  const group = groupFor(name);
  return [name.replaceAll("-", " "), name, group?.title ?? "", "@usex/sync-store-" + name].some(
    (s) => s.toLowerCase().includes(search.trim().toLowerCase()),
  );
}
