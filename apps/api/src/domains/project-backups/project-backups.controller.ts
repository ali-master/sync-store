import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AdminService } from "../admin/admin.service";
import { AdminGuard } from "../admin/admin.guard";
import { Database, InjectDatabase } from "../../modules/db";
import { backupPermissions, backupTenant, backupProject } from "./backup-access";
import type { StoragePrincipal } from "../server-storage/access";
import { ProjectBackupsService } from "./project-backups.service";

@ApiTags("Project backups")
@ApiBearerAuth()
@Controller("admin/project-backups")
@UseGuards(AdminGuard)
export class ProjectBackupsController {
  constructor(
    private readonly backups: ProjectBackupsService,
    private readonly admin: AdminService,
    @InjectDatabase() private readonly db: Database,
  ) {}

  @Get("access")
  @Header("Cache-Control", "private, no-store")
  permissions(@Req() req: StoragePrincipal) {
    return backupPermissions(req);
  }

  private async scope(req: StoragePrincipal, tenantId: unknown, write: boolean) {
    const tenant = backupTenant(req, tenantId, write);
    if (tenant && !(await this.db.orm.tenants.where({ id: tenant, isActive: true }).first()))
      throw new NotFoundException("Active tenant not found");
    return { actor: req.apiKey.id, tenant };
  }

  @Get("export")
  @Header("Cache-Control", "private, no-store")
  async export(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Query("projectId") project: string | undefined,
  ) {
    const scope = await this.scope(req, tenant, false);
    const selected = backupProject(req, project);
    const result = await this.backups.export(scope, selected);
    await this.admin.audit(
      scope.actor,
      "admin.project-backup.export",
      JSON.stringify([scope.tenant, selected]),
    );
    return result;
  }

  @Post("uploads")
  async begin(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Body() body: { length?: unknown },
  ) {
    return this.backups.begin(await this.scope(req, tenant, true), body?.length);
  }

  @Post("uploads/:id/parts/:index")
  async upload(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Param("id") id: string,
    @Param("index") index: string,
    @Body() body: { data?: unknown },
  ) {
    if (!/^(?:0|[1-9][0-9]?)$/.test(index)) throw new BadRequestException("Invalid part number");
    return this.backups.upload(await this.scope(req, tenant, true), id, Number(index), body?.data);
  }

  @Post("uploads/:id/preview")
  async preview(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Param("id") id: string,
  ) {
    return this.backups.preview(await this.scope(req, tenant, true), id);
  }

  @Get("previews/:id/:kind")
  @Header("Cache-Control", "private, no-store")
  async inspect(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Param("id") id: string,
    @Param("kind") kind: string,
    @Query("offset") offset?: string,
  ) {
    return this.backups.inspect(
      await this.scope(req, tenant, true),
      id,
      kind,
      Number(offset ?? "0"),
    );
  }

  @Post("previews/:id/restore")
  async restore(
    @Req() req: StoragePrincipal,
    @Query("tenantId") tenant: string | undefined,
    @Param("id") id: string,
    @Body() body: { name?: unknown },
  ) {
    const scope = await this.scope(req, tenant, true);
    const result = await this.backups.restore(scope, id, body?.name);
    await this.admin.audit(scope.actor, "admin.project-backup.restore", result.projectId);
    return result;
  }
}
