import { experiments } from "./experiments";
import { plugin_sdk } from "./plugin-sdk";
import { capacity } from "./capacity";
import { mcp_gateway } from "./mcp-gateway";
import { memory } from "./memory";
import { frameworks } from "./frameworks";
import { languages } from "./languages";
import { emulator } from "./emulator";
import { infra } from "./infra";
import { cli } from "./cli";
import { backup } from "./backup";
import { chaos } from "./chaos";
import { incidents } from "./incidents";
import { resilience } from "./resilience";
import { telemetry } from "./telemetry";
import { governance } from "./governance";
import { version_control } from "./version-control";
import { vector } from "./vector";
import { search } from "./search";
import { database } from "./database";
import { cdc } from "./cdc";
import { workflows } from "./workflows";
import { transactions } from "./transactions";
import { edge } from "./edge";
import { regions } from "./regions";
import { audit } from "./audit";
import { workload_identity } from "./workload-identity";
import { secrets } from "./secrets";
import { identity } from "./identity";
import { permissions } from "./permissions";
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
  cache,
  locks: locksService,
  tabs,
  pubsub,
  presence,
  webhooks,
  scheduler,
  flags,
  "dead-letters": deadLetters,
  "rate-limiter": limits,
  schema,
  agents,
  storage,
  recovery,
  alerts,
  permissions: permissions,
  identity: identity,
  secrets: secrets,
  "workload-identity": workload_identity,
  audit: audit,
  regions: regions,
  edge: edge,
  transactions: transactions,
  workflows: workflows,
  cdc: cdc,
  database: database,
  search: search,
  vector: vector,
  "version-control": version_control,
  governance: governance,
  telemetry: telemetry,
  resilience: resilience,
  incidents: incidents,
  chaos: chaos,
  backup: backup,
  cli: cli,
  infra: infra,
  emulator: emulator,
  languages: languages,
  frameworks: frameworks,
  memory: memory,
  "mcp-gateway": mcp_gateway,
  capacity: capacity,
  "plugin-sdk": plugin_sdk,
  experiments: experiments,
};
