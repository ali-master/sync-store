import { flags } from "./flags";
import { scheduler } from "./scheduler";
import { webhooks } from "./webhooks";
import { presence } from "./presence";
import { pubsub } from "./pubsub";
import { tabs } from "./tabs";
import { locksService } from "./locks";
import { cache } from "./cache";
import type { Operation } from "./operation";
export const services: Record<string, Record<string, Operation>> = {
  flags: flags,
  scheduler: scheduler,
  webhooks: webhooks,
  presence: presence,
  pubsub: pubsub,
  tabs: tabs,
  locks: locksService,
  cache,
};
