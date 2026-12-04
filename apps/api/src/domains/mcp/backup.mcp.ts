import { Injectable } from "@nestjs/common";
import { Tool, type McpContext } from "@nestjs/mcp";
import * as z from "zod";
import { ProjectBackupsController } from "../project-backups/project-backups.controller";
import { McpAccess } from "./mcp-access";
const tenantId = z.string().optional(),
  id = z.string().min(1).max(128);
const exportInput = z.object({ tenantId, projectId: z.string().optional() });
const beginInput = z.object({ tenantId, length: z.number().int().positive() });
const uploadInput = z.object({
  tenantId,
  id,
  index: z.number().int().min(0).max(99),
  data: z.string(),
});
const previewInput = z.object({ tenantId, id });
const inspectInput = z.object({
  tenantId,
  id,
  kind: z.enum(["sync", "kv", "objects", "branches"]),
  offset: z.number().int().nonnegative().optional(),
});
const restoreInput = z.object({ tenantId, id, name: z.string().min(1) });
@Injectable()
export class BackupMcp {
  constructor(
    private access: McpAccess,
    private backups: ProjectBackupsController,
  ) {}
  @Tool({
    name: "admin-backup-export",
    title: "Backup export",
    description:
      "Project backup export with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: exportInput,
  })
  async export(i: z.infer<typeof exportInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "GET",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.export(actor, i.tenantId, i.projectId);
  }
  @Tool({
    name: "admin-backup-begin",
    title: "Backup begin",
    description:
      "Project backup begin with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: beginInput,
  })
  async begin(i: z.infer<typeof beginInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "POST",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.begin(actor, i.tenantId, { length: i.length });
  }
  @Tool({
    name: "admin-backup-upload",
    title: "Backup upload",
    description:
      "Project backup upload with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: uploadInput,
  })
  async upload(i: z.infer<typeof uploadInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "POST",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.upload(actor, i.tenantId, i.id, String(i.index), { data: i.data });
  }
  @Tool({
    name: "admin-backup-preview",
    title: "Backup preview",
    description:
      "Project backup preview with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: previewInput,
  })
  async preview(i: z.infer<typeof previewInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "POST",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.preview(actor, i.tenantId, i.id);
  }
  @Tool({
    name: "admin-backup-inspect",
    title: "Backup inspect",
    description:
      "Project backup inspect with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: inspectInput,
  })
  async inspect(i: z.infer<typeof inspectInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "GET",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.inspect(actor, i.tenantId, i.id, i.kind, String(i.offset ?? 0));
  }
  @Tool({
    name: "admin-backup-restore",
    title: "Backup restore",
    description:
      "Project backup restore with administrator backup permissions. Requires an administrator key with access to this operation.",
    annotations: { readOnlyHint: false, openWorldHint: false },
    inputSchema: restoreInput,
  })
  async restore(i: z.infer<typeof restoreInput>, ctx: McpContext) {
    const actor = await this.access.authorize(ctx, {
      method: "POST",
      scope: "admin",
      path: "admin/project-backups",
    });
    return this.backups.restore(actor, i.tenantId, i.id, { name: i.name });
  }
}
