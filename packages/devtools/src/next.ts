import { createDevtoolsHandler } from "./report";
export function devtoolsRoute(...args: Parameters<typeof createDevtoolsHandler>) {
  return { dynamic: "force-dynamic" as const, GET: createDevtoolsHandler(...args) };
}
