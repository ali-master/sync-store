import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { assertServerStoragePolicy, type StoragePrincipal } from "../server-storage/access";

export function backupPermissions(req: StoragePrincipal) {
  const key = req.apiKey;
  assertServerStoragePolicy(
    req.access,
    JSON.parse(key.allowedKeyPatterns || "[]"),
    JSON.parse(key.blockedKeyPatterns || "[]"),
  );
  if (Object.keys(req.access.backendNamespaces ?? {}).length)
    throw new ForbiddenException("Whole-project access is required");
  const methods: string[] = JSON.parse(key.allowedMethods || '["GET","POST"]');
  const allows = (method: string) => !methods.length || methods.includes(method);
  return {
    projectId: req.access.projectId,
    canSelectProject: req.access.projectId === "default",
    canSelectTenant: !key.tenantId && req.access.projectId === "default",
    canExport: key.canRead && allows("GET"),
    canRestore:
      key.canRead &&
      key.canWrite &&
      req.access.projectId === "default" &&
      allows("GET") &&
      allows("POST"),
  };
}

export function backupTenant(req: StoragePrincipal, tenantId: unknown, write: boolean) {
  const key = req.apiKey;
  const limits = backupPermissions(req);
  if (write ? !limits.canRestore : !limits.canExport)
    throw new ForbiddenException("Project backup permission required");
  if (
    tenantId !== undefined &&
    tenantId !== null &&
    (typeof tenantId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(tenantId))
  )
    throw new BadRequestException("Invalid tenant");
  const own = key.tenantId ?? null;
  const tenant =
    tenantId === undefined ? own : tenantId === "default" ? null : (tenantId as string | null);
  if (!limits.canSelectTenant && own !== tenant)
    throw new ForbiddenException("Tenant selection is outside this administrator's scope");
  return tenant;
}

export function backupProject(req: StoragePrincipal, project?: string) {
  const selected = project ?? req.access.projectId;
  if (req.access.projectId !== "default" && selected !== req.access.projectId)
    throw new ForbiddenException("Project is outside this credential");
  return selected;
}
