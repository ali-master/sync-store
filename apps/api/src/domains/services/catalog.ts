import { tabs } from "./tabs";
import { locksService } from "./locks";
import { cache } from "./cache";
import type { Operation } from "./operation";
export const services: Record<string, Record<string, Operation>> = {
  tabs: tabs,
  locks: locksService,
  cache,
};
