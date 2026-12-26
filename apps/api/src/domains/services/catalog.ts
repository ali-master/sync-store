import { alerts } from "./alerts";
import { recovery } from "./recovery";
import { storage } from "./storage";
import { agents } from "./agents";
import { schema } from "./schema";
import { limits } from "./rate-limiter";
import { deadLetters } from "./dead-letters";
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
  alerts: alerts,
  recovery: recovery,
  storage: storage,
  agents: agents,
  schema: schema,
  "rate-limiter": limits,
  "dead-letters": deadLetters,
  flags: flags,
  scheduler: scheduler,
  webhooks: webhooks,
  presence: presence,
  pubsub: pubsub,
  tabs: tabs,
  locks: locksService,
  cache,
};
