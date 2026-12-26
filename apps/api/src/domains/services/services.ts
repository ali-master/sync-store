import { protect } from "./resilience";
import { observed } from "./telemetry";
import { archiveExpired } from "./governance";
import { randomUUID } from "node:crypto";
import { appendAudit, signing } from "./audit";
import { secretAccess } from "./secrets";
import { ensureFlagIndexes } from "./flag-versions";
import { ProjectBackupsService } from "../project-backups/project-backups.service";
import { dispatchSchedule } from "./scheduler";
import { evaluateAlerts } from "./alerts";
import { Cron, Interval } from "@nestjs/schedule";
import { deliverHook } from "./webhooks";
import {
  Body,
  Controller,
  Get,
  Header,
  Injectable,
  Param,
  Post,
  Req,
  ForbiddenException,
  NotFoundException,
  UseGuards,
} from "@nestjs/common";
import { Tool, type McpContext } from "@nestjs/mcp";
import { Database, InjectDatabase } from "../../modules/db";
import { AdminGuard } from "../admin/admin.guard";
import {
  serverStorageOwner,
  assertServerStoragePolicy,
  type StoragePrincipal,
} from "../server-storage/access";
import { ApiKeyGuard } from "../sync-storage/guards/api-key.guard";
import { QueuesService } from "../queues/queues.service";
import { McpAccess } from "../mcp/mcp-access";
import { recovery } from "./recovery";
import { services } from "./catalog";
import { identifier, type Operation } from "./operation";

const names = new Map<Operation, string>();
for (const [action, op] of Object.entries(secretAccess)) names.set(op, "secrets." + action);
for (const [service, group] of Object.entries(services))
  for (const [action, op] of Object.entries(group)) names.set(op, service + "." + action);

function lookup(service: string, action: string) {
  const group = Object.hasOwn(services, service) && services[service];
  if (!group || !Object.hasOwn(group, action))
    throw new NotFoundException("Unknown service operation");
  return group[action];
}
function unrestricted(req: StoragePrincipal) {
  assertServerStoragePolicy(
    req.access,
    JSON.parse(req.apiKey.allowedKeyPatterns || "[]"),
    JSON.parse(req.apiKey.blockedKeyPatterns || "[]"),
  );
  if (Object.keys(req.access.backendNamespaces ?? {}).length) throw new ForbiddenException();
}

@Injectable()
export class ServiceOperations {
  constructor(
    @InjectDatabase() private database: Database,
    private queues: QueuesService,
    private backups: ProjectBackupsService,
  ) {}
  private delivering = false;
  private scheduling = false;
  @Interval(500)
  async sendWebhook() {
    if (this.delivering) return;
    this.delivering = true;
    try {
      await deliverHook(this.database.native);
    } finally {
      this.delivering = false;
    }
  }
  @Interval(1000)
  async schedule() {
    if (this.scheduling) return;
    this.scheduling = true;
    try {
      for (let count = 0; count < 32; count++) {
        if (!(await dispatchSchedule(this.database, this.queues))) break;
      }
    } finally {
      this.scheduling = false;
    }
  }
  @Cron("5 */5 * * * *")
  async alert() {
    await evaluateAlerts(this.database);
  }
  @Interval(60000) async archive() {
    await archiveExpired(this.database);
  }
  async onModuleInit() {
    await this.database.native.collection("project_reviews").createIndex({ owner: 1, at: -1 });
    await this.database.native.collection("signed_plugins").createIndex({ owner: 1, namespace: 1 });
    await this.database.native
      .collection("gateway_windows")
      .createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    await this.database.native
      .collection("agent_memories")
      .createIndexes([
        { key: { partition: 1, at: -1 } },
        { key: { expires: 1 }, expireAfterSeconds: 0 },
      ]);
    await this.database.native.collection("backup_manifests").createIndex({ owner: 1, at: -1 });
    await this.database.native.collection("chaos_runs").createIndex({ owner: 1, at: -1 });
    await this.database.native
      .collection("service_incidents")
      .createIndex({ owner: 1, id: 1, version: -1 }, { unique: true });
    await this.database.native
      .collection("service_spans")
      .createIndexes([
        { key: { at: 1 }, expireAfterSeconds: 604800 },
        { key: { owner: 1, at: -1 } },
        { key: { owner: 1, traceId: 1, at: 1 } },
      ]);
    await this.database.native
      .collection("service_documents")
      .createIndex({ retention: 1 }, { sparse: true });
    await this.database.native
      .collection("service_vectors")
      .createIndex({ partition: 1, model: 1, tag: 1, dimensions: 1, id: 1 });
    await this.database.native
      .collection("service_search")
      .createIndex({ partition: 1, tokens: 1 });
    await this.database.native
      .collection("service_documents")
      .createIndexes([
        { key: { partition: 1, seq: 1 }, unique: true },
        { key: { partition: 1, tag: 1, seq: 1 } },
      ]);
    await this.database.native
      .collection("audit_ledger")
      .createIndex({ owner: 1, seq: 1 }, { unique: true });
    await this.database.native
      .collection("secret_versions")
      .createIndex({ owner: 1, namespace: 1, name: 1, version: -1 }, { unique: true });
    await this.database.native
      .collection("secret_access")
      .createIndex({ owner: 1, namespace: 1, name: 1, at: -1 });
    await this.database.native
      .collection("secret_leases")
      .createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    await this.database.native.collection("service_directory").createIndex({ kind: 1, _id: 1 });
    await this.database.native
      .collection("service_alerts")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.database.native.collection("service_alerts").createIndex({ owner: 1, end: -1 });

    await this.database.native
      .collection("queue_jobs")
      .createIndex({ owner: 1, availableAt: 1 }, { partialFilterExpression: { terminal: true } });
    await this.database.native.collection("service_agents").createIndex({ owner: 1 });
    await this.database.native
      .collection("agent_approvals")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.database.native
      .collection("agent_approvals")
      .createIndex({ owner: 1, state: 1, expiresAt: 1 });

    await this.database.native.collection("service_limits").createIndex({ owner: 1 });
    await this.database.native
      .collection("limit_counts")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    await ensureFlagIndexes(this.database.native);
    await this.database.native.collection("service_flags").createIndex({ owner: 1, namespace: 1 });

    await this.database.native.collection("service_schedules").createIndex({ next: 1 });
    await this.database.native
      .collection("service_schedules")
      .createIndex({ owner: 1, namespace: 1, next: 1 });
    await this.database.native
      .collection("schedule_runs")
      .createIndex({ owner: 1, namespace: 1, at: -1 });
    await this.database.native
      .collection("schedule_runs")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    const hooks = this.database.native.collection("webhook_deliveries");
    await hooks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await hooks.createIndex({ due: 1 }, { sparse: true });
    await hooks.createIndex({ owner: 1, namespace: 1, expiresAt: -1 });

    const members = this.database.native.collection("service_presence");
    await members.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await members.createIndex({ owner: 1, namespace: 1, expiresAt: -1 });

    const events = this.database.native.collection("channel_events");
    await events.createIndex({ owner: 1, namespace: 1, seq: 1 }, { unique: true });
    await events.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    const cache = this.database.native.collection("service_cache");
    await cache.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await cache.createIndex({ owner: 1, namespace: 1, expiresAt: 1 });
  }
  async execute(
    req: StoragePrincipal & { auditOperator?: string },
    namespace: string,
    op: Operation,
    body: unknown,
    via: "api" | "admin" | "mcp" = "api",
  ) {
    if (!identifier.safeParse(namespace).success) throw new NotFoundException("Invalid namespace");
    if (op.read ? !req.apiKey.canRead : !req.apiKey.canWrite) throw new ForbiddenException();
    if (op.scope.startsWith("admin:")) {
      unrestricted(req);
      if (
        (op === recovery.preview ||
          op === recovery.restore ||
          Object.values(services.backup).includes(op)) &&
        !req.apiKey.canRead
      )
        throw new ForbiddenException("Recovery requires read and write permissions");
    }
    const ctx = {
      database: this.database,
      queues: this.queues,
      backups: this.backups,
      owner: serverStorageOwner(req),
      namespace,
      actor: req.apiKey.id,
      via,
      operator: req.auditOperator,
      subject: (req as StoragePrincipal & { clientSession?: { userId: string } }).clientSession
        ?.userId,
      project: req.access.projectId,
      tenant: req.apiKey.tenantId ?? null,
    };
    const name = names.get(op) ?? op.scope;
    const run = () =>
      observed(ctx, name, () =>
        op.scope.startsWith("admin:")
          ? op.run(ctx, body)
          : protect(ctx, name, () => op.run(ctx, body)),
      );
    if (!signing || (op.read && !name.startsWith("secrets."))) return run();
    const id = randomUUID();
    await appendAudit(ctx, name, "started", id);
    let result: unknown;
    try {
      result = await run();
    } catch (e) {
      await appendAudit(ctx, name, "failed", id);
      throw e;
    }
    await appendAudit(ctx, name, "completed", id);
    return result;
  }
}
@Controller("services")
export class ServicesController {
  constructor(
    private ops: ServiceOperations,
    private keys: ApiKeyGuard,
  ) {}
  @Post(":namespace/:service/:action")
  @Header("Cache-Control", "private, no-store")
  async dispatch(
    @Req() req: any,
    @Param("namespace") namespace: string,
    @Param("service") service: string,
    @Param("action") action: string,
    @Body() body: unknown,
  ) {
    const op =
      service === "secrets" && Object.hasOwn(secretAccess, action)
        ? secretAccess[action as keyof typeof secretAccess]
        : lookup(service, action);
    if (op.scope.startsWith("admin:")) throw new ForbiddenException();
    await this.keys.authorize(req, op.scope);
    return this.ops.execute(req, namespace, op, body);
  }
}
@Controller("admin/services")
@UseGuards(AdminGuard)
export class ServiceConsole {
  constructor(private ops: ServiceOperations) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  catalog(@Req() req: StoragePrincipal) {
    unrestricted(req);
    return Object.entries(services).map(([name, group]) => ({
      name,
      actions: Object.entries(group).map(([action, { description, sample, scope, read }]) => ({
        action,
        description,
        sample,
        scope,
        read,
      })),
    }));
  }
  @Post(":namespace/:service/:action")
  @Header("Cache-Control", "private, no-store")
  run(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("service") service: string,
    @Param("action") action: string,
    @Body() body: unknown,
  ) {
    unrestricted(req);
    return this.ops.execute(req, namespace, lookup(service, action), body, "admin");
  }
}

@Injectable()
export class ServicesMcp {
  constructor(
    readonly access: McpAccess,
    readonly ops: ServiceOperations,
  ) {}
}
// Each registered operation gets its own discoverable tool and independent MCP policy.
for (const [service, group] of Object.entries(services)) {
  for (const [action, op] of Object.entries(group)) {
    if (service === "agents" && !op.read) continue;
    const name = service + "-" + action;
    const admin = op.scope.startsWith("admin:");
    const method = async function (
      this: ServicesMcp,
      input: { namespace: string },
      ctx: McpContext,
    ) {
      const { namespace, ...body } = input;
      const req = await this.access.authorize(ctx, {
        scope: admin ? "admin" : op.scope,
        method: "POST",
        namespace,
        path: "services/" + namespace + "/" + service + "/" + action,
      });
      return this.ops.execute(req, namespace, op, body, "mcp");
    };
    Object.defineProperty(ServicesMcp.prototype, name, { value: method, configurable: true });
    Tool({
      name,
      title: name,
      description:
        op.description +
        (admin ? " Requires an administrator key." : " Required scope: " + op.scope),
      inputSchema: op.schema.extend({ namespace: identifier }),
      annotations: { readOnlyHint: op.read },
    })(ServicesMcp.prototype, name, Object.getOwnPropertyDescriptor(ServicesMcp.prototype, name)!);
  }
}
