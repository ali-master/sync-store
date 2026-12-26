import { admitTool } from "../services/mcp-gateway";
import { checkAgent } from "../services/agents";
import { ServicesMcp } from "../services/services";
import { ObjectId } from "mongodb";
import { BackupMcp } from "./backup.mcp";
import {
  BadRequestException,
  Body,
  CallHandler,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  Put,
  Query,
  Req,
  UseGuards,
  Header,
} from "@nestjs/common";
import { McpExecutionContext, type McpContextType } from "@nestjs/mcp";
import { defer, lastValueFrom } from "rxjs";
import { randomUUID } from "node:crypto";
import { Database, InjectDatabase } from "../../modules/db";
import { AdminGuard } from "../admin/admin.guard";
import { AdminMcp } from "./admin.mcp";
import { StorageMcp } from "./storage.mcp";
import { BackendMcp } from "./backend.mcp";
import { VersioningMcp } from "./versioning.mcp";
import { ConflictsMcp } from "./conflicts.mcp";
import { PromptsMcp } from "./prompts.mcp";

export const primitives = [
  StorageMcp,
  VersioningMcp,
  ConflictsMcp,
  AdminMcp,
  PromptsMcp,
  BackendMcp,
  BackupMcp,
  ServicesMcp,
];
export const catalog = primitives.flatMap((cls) =>
  Object.getOwnPropertyNames(cls.prototype).flatMap((method) => {
    const entry = Reflect.getMetadata(
      "nestjs:mcp:primitive",
      cls.prototype[method as keyof typeof cls.prototype],
    );
    return entry
      ? [
          {
            name: String(entry.options.name ?? method),
            title: String(entry.options.title ?? entry.options.name ?? method),
            kind: String(entry.kind),
          },
        ]
      : [];
  }),
);
type Actor = { tenant: string | null; project: string; keyId: string };
type Rule = { _id: string; enabled: boolean; keys: string[] };
@Injectable()
export class McpControl {
  constructor(@InjectDatabase() private db: Database) {}
  private get events() {
    return this.db.native.collection("mcp_events");
  }
  private get rules() {
    return this.db.native.collection<Rule>("mcp_rules");
  }
  async onModuleInit() {
    try {
      await this.db.native.createCollection("mcp_events", {
        timeseries: { timeField: "at", metaField: "meta", granularity: "seconds" },
      });
    } catch (e) {
      if ((e as { code?: number }).code !== 48) throw e;
    }
    const info = await this.db.native.listCollections({ name: "mcp_events" }).next();
    if (!info || !("options" in info) || info.options?.timeseries?.timeField !== "at")
      throw new Error("mcp_events requires a time-series collection");
    await this.events.createIndex({ "meta.tenant": 1, at: -1 });
  }
  async receipt(request: any, status: "received" | "rejected") {
    const actor = request.mcpPrincipal;
    const known = new Set([
      "initialize",
      "ping",
      "tools/list",
      "tools/call",
      "resources/list",
      "resources/read",
      "resources/templates/list",
      "prompts/list",
      "prompts/get",
      "notifications/initialized",
      "notifications/cancelled",
    ]);
    const method = request.body?.method;
    await this.events.insertOne({
      at: new Date(),
      id: randomUUID(),
      meta: {
        tenant: actor?.tenant ?? null,
        kind: "transport",
        name: known.has(method) ? method : "transport",
      },
      project: actor?.project ?? null,
      keyId: actor?.keyId ?? null,
      status,
      durationMs: 0,
    });
  }
  async run<T>(
    actor: Actor,
    name: string,
    kind: string,
    input: unknown,
    execute: () => Promise<T>,
  ) {
    const start = Date.now(),
      id = randomUUID(),
      meta = { tenant: actor.tenant, name, kind };
    const record = (status: string) =>
      this.events.insertOne({
        at: new Date(),
        id,
        meta,
        keyId: actor.keyId,
        project: actor.project,
        status,
        durationMs: Date.now() - start,
      });
    await record("started");
    let result: T;
    try {
      const rule = await this.rules.findOne({ _id: JSON.stringify([actor.tenant, name]) });
      if (rule && (!rule.enabled || (rule.keys.length && !rule.keys.includes(actor.keyId))))
        throw new ForbiddenException("MCP access denied");
      await admitTool(this.db, JSON.stringify([actor.tenant, actor.project]), actor.keyId, input);
      await checkAgent(this.db, actor, name, input);
      result = await execute();
    } catch (e) {
      await record([401, 403].includes((e as any)?.getStatus?.()) ? "denied" : "failed");
      throw e;
    }
    await record((result as any)?.isError ? "failed" : "success");
    return result;
  }
  async report(tenant: string | null, before?: string, status?: string, name?: string) {
    const since = new Date(Date.now() - 86400000);
    const [stamp, oid] = before?.split("~") ?? [];
    if (before && (!oid || !ObjectId.isValid(oid)))
      throw new BadRequestException("Invalid event cursor");
    const cursor = stamp ? new Date(stamp) : new Date();
    if (!Number.isFinite(+cursor)) throw new BadRequestException("Invalid time");
    if (
      status &&
      ![
        "started",
        "success",
        "failed",
        "denied",
        "received",
        "rejected",
        "policy-updated",
      ].includes(status)
    )
      throw new BadRequestException("Unknown event status");
    if (name && (typeof name !== "string" || name.length > 128))
      throw new BadRequestException("Invalid tool name");
    const filters = {
      "meta.tenant": tenant,
      ...(status ? { status } : {}),
      ...(name ? { "meta.name": name } : {}),
    };
    const match = { ...filters, at: { $gte: since } };
    const [rules, events, series] = await Promise.all([
      this.rules
        .find({ _id: { $in: catalog.map((t) => JSON.stringify([tenant, t.name])) } })
        .toArray(),
      this.events
        .find({
          ...filters,
          ...(oid
            ? { $or: [{ at: { $lt: cursor } }, { at: cursor, _id: { $lt: new ObjectId(oid) } }] }
            : {}),
        })
        .sort({ at: -1, _id: -1 })
        .limit(101)
        .toArray(),
      this.events
        .aggregate([
          { $match: match },
          {
            $group: {
              _id: { hour: { $dateTrunc: { date: "$at", unit: "hour" } }, status: "$status" },
              count: { $sum: 1 },
            },
          },
          { $sort: { "_id.hour": 1 } },
        ])
        .toArray(),
    ]);
    return {
      tools: catalog.map((t) => ({
        ...t,
        ...(rules.find((r) => r._id === JSON.stringify([tenant, t.name])) ?? {
          enabled: true,
          keys: [],
        }),
      })),
      events: events.slice(0, 100),
      next: events.length > 100 ? events[99].at.toISOString() + "~" + events[99]._id : null,
      series,
    };
  }
  async update(tenant: string | null, name: string, body: Partial<Rule>, keyId: string) {
    if (
      !catalog.some((t) => t.name === name) ||
      typeof body?.enabled !== "boolean" ||
      !Array.isArray(body.keys) ||
      body.keys.length > 100 ||
      body.keys.some((k) => typeof k !== "string" || !k.length || k.length > 128)
    )
      throw new BadRequestException("Invalid tool policy");
    await this.rules.updateOne(
      { _id: JSON.stringify([tenant, name]) },
      { $set: { enabled: body.enabled, keys: [...new Set(body.keys)] } },
      { upsert: true },
    );
    await this.events.insertOne({
      at: new Date(),
      id: randomUUID(),
      meta: { tenant, name, kind: "policy" },
      status: "policy-updated",
      project: "default",
      keyId,
      durationMs: 0,
      enabled: body.enabled,
      allowedKeyCount: body.keys.length,
    });
    return { saved: true };
  }
}
@Injectable()
export class McpAudit {
  constructor(private control: McpControl) {}
  intercept(ctx: ExecutionContext, next: CallHandler) {
    if (ctx.getType<McpContextType>() !== "mcp") return next.handle();
    const m = McpExecutionContext.create(ctx),
      req = m.getRequest();
    const actor = req?.mcpPrincipal ?? req?.raw?.mcpPrincipal;
    if (!actor) throw new ForbiddenException("Missing MCP principal");
    return defer(() =>
      this.control.run(
        actor,
        m.getName()!,
        m.getKind()!,
        {
          arguments: m.getInput(),
          userId: req.headers?.["x-user-id"],
          branch: req.headers?.["x-branch"] ?? "main",
          instanceId: req.headers?.["x-instance-id"],
        },
        () => lastValueFrom(next.handle()),
      ),
    );
  }
}
@Controller("admin/mcp-control")
@UseGuards(AdminGuard)
export class McpConsole {
  constructor(private control: McpControl) {}
  private tenant(req: any) {
    if (
      Object.keys(req.access.backendNamespaces ?? {}).length ||
      req.access.projectId !== "default" ||
      req.access.readPrefixes.length ||
      req.access.writePrefixes.length ||
      JSON.parse(req.apiKey.allowedKeyPatterns || "[]").length ||
      JSON.parse(req.apiKey.blockedKeyPatterns || "[]").length
    )
      throw new ForbiddenException("Tenant administrator required");
    return req.apiKey.tenantId ?? null;
  }
  @Get() @Header("Cache-Control", "private, no-store") report(
    @Req() req: any,
    @Query("before") before?: string,
    @Query("status") status?: string,
    @Query("name") name?: string,
  ) {
    return this.control.report(this.tenant(req), before, status, name);
  }
  @Put(":name") set(@Req() req: any, @Param("name") name: string, @Body() body: Partial<Rule>) {
    return this.control.update(this.tenant(req), name, body, req.apiKey.id);
  }
}
