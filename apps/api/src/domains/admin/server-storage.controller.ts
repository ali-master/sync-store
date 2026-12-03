import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { InjectDatabase, type Database } from "../../modules/db";
import { DurableObjectsService } from "../durable-objects/durable-objects.service";
import { QueuesService } from "../queues/queues.service";
import { KvService } from "../kv/kv.service";
import { assertServerStoragePolicy, type StoragePrincipal } from "../server-storage/access";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";

type Selection = { tenantId?: string; projectId?: string };

function access(request: StoragePrincipal) {
  const { apiKey: key, access: policy } = request;
  assertServerStoragePolicy(
    policy,
    JSON.parse(key.allowedKeyPatterns || "[]"),
    JSON.parse(key.blockedKeyPatterns || "[]"),
  );
  const methods: string[] = JSON.parse(key.allowedMethods || '["GET","POST"]');
  const permits = (method: string) => !methods.length || methods.includes(method);
  return {
    tenantId: key.tenantId ?? null,
    projectId: policy.projectId,
    canRead: key.canRead && permits("GET"),
    canPut: key.canWrite && permits("PUT"),
    canDelete: key.canWrite && permits("DELETE"),
    canSelectTenant: !key.tenantId && policy.projectId === "default",
    canSelectProject: policy.projectId === "default",
  };
}

@ApiTags("Backend storage administration")
@ApiBearerAuth()
@Controller("admin")
@UseGuards(AdminGuard)
export class ServerStorageAdminController {
  constructor(
    private readonly kv: KvService,
    private readonly objects: DurableObjectsService,
    private readonly admin: AdminService,
    @InjectDatabase() private readonly database: Database,
    private readonly queues: QueuesService,
  ) {}

  @Get("server-storage/access")
  @Header("Cache-Control", "private, no-store")
  permissions(@Req() req: StoragePrincipal) {
    return access(req);
  }

  private async owner(req: StoragePrincipal, query: Selection) {
    const limits = access(req);
    for (const id of [query.tenantId, query.projectId]) {
      if (id !== undefined && (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)))
        throw new BadRequestException("Invalid tenant or project");
    }
    const selectedTenant = query.tenantId === "default" ? null : query.tenantId;
    const tenant = selectedTenant === undefined ? limits.tenantId : selectedTenant;
    const project = query.projectId ?? limits.projectId;
    if (
      (!limits.canSelectTenant && tenant !== limits.tenantId) ||
      (!limits.canSelectProject && project !== limits.projectId)
    )
      throw new ForbiddenException("Selection is outside the administrator's scope");
    if (
      tenant !== limits.tenantId &&
      tenant &&
      !(await this.database.orm.tenants.where({ id: tenant, isActive: true }).first())
    )
      throw new NotFoundException("Active tenant not found");
    if (
      project !== "default" &&
      !(await this.database.native
        .collection<{ _id: string; tenantId?: string | null }>("projects")
        .findOne({ _id: project, tenantId: tenant }, { projection: { _id: 1 } }))
    )
      throw new NotFoundException("Project not found in selected tenant");
    return JSON.stringify([tenant, project]);
  }

  @Get("queues/:namespace/failed")
  @Header("Cache-Control", "private, no-store")
  async failedJobs(
    @Req() req: StoragePrincipal,
    @Param("namespace") queue: string,
    @Query() q: Selection,
  ) {
    return this.queues.failed(await this.owner(req, q), queue);
  }

  @Get("kv/:namespace/keys")
  @Header("Cache-Control", "private, no-store")
  async keys(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Query() q: Selection & { prefix?: string; cursor?: string; limit?: string },
  ) {
    return this.kv.list(await this.owner(req, q), ns, {
      prefix: q.prefix,
      cursor: q.cursor,
      limit: q.limit,
    });
  }

  @Get("kv/:namespace/keys/:key")
  @Header("Cache-Control", "private, no-store")
  async value(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("key") key: string,
    @Query() q: Selection,
  ) {
    return this.kv.get(await this.owner(req, q), ns, key);
  }

  @Put("kv/:namespace/keys/:key")
  async putValue(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("key") key: string,
    @Query() q: Selection,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(req, q);
    const result = await this.kv.put(owner, ns, key, body);
    await this.admin.audit(req.apiKey.id, "admin.kv.put", JSON.stringify([owner, ns, key]));
    return result;
  }

  @Delete("kv/:namespace/keys/:key")
  async removeValue(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("key") key: string,
    @Query() q: Selection,
  ) {
    const owner = await this.owner(req, q);
    const result = await this.kv.remove(owner, ns, key);
    await this.admin.audit(req.apiKey.id, "admin.kv.delete", JSON.stringify([owner, ns, key]));
    return result;
  }

  @Get("durable-objects/:namespace/objects")
  @Header("Cache-Control", "private, no-store")
  async objectsPage(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Query() q: Selection & { after?: string; limit?: string },
  ) {
    return this.objects.list(await this.owner(req, q), ns, q.after, q.limit);
  }

  @Get("durable-objects/:namespace/objects/:id")
  @Header("Cache-Control", "private, no-store")
  async state(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("id") id: string,
    @Query() q: Selection,
  ) {
    return this.objects.get(await this.owner(req, q), ns, id);
  }

  @Put("durable-objects/:namespace/objects/:id")
  async putState(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("id") id: string,
    @Query() q: Selection,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(req, q);
    const result = await this.objects.put(owner, ns, id, body);
    await this.admin.audit(
      req.apiKey.id,
      "admin.durable-objects.put",
      JSON.stringify([owner, ns, id]),
    );
    return result;
  }

  @Delete("durable-objects/:namespace/objects/:id")
  async deleteState(
    @Req() req: StoragePrincipal,
    @Param("namespace") ns: string,
    @Param("id") id: string,
    @Query() q: Selection & { expectedVersion?: string },
  ) {
    const owner = await this.owner(req, q);
    const result = await this.objects.delete(owner, ns, id, q.expectedVersion);
    await this.admin.audit(
      req.apiKey.id,
      "admin.durable-objects.delete",
      JSON.stringify([owner, ns, id]),
    );
    return result;
  }
}
