import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { AccessPolicy } from "../sync-storage/services/access-policy";

const dataScopes = ["kv:read", "kv:write", "durable-objects:read", "durable-objects:write"];
export function isServerStorageScope(scope: unknown): scope is string {
  return typeof scope === "string" && dataScopes.includes(scope);
}

export function mergeDataScopes(input: unknown, existing: string): string {
  if (
    !Array.isArray(input) ||
    input.length > dataScopes.length ||
    !input.every(isServerStorageScope)
  )
    throw new BadRequestException("Invalid backend storage permissions");
  const other: string[] = JSON.parse(existing).filter(
    (scope: string) => !isServerStorageScope(scope),
  );
  return JSON.stringify([...new Set([...other, ...input])]);
}

export interface StoragePrincipal {
  apiKey: {
    id: string;
    tenantId?: string | null;
    canRead: boolean;
    canWrite: boolean;
    allowedMethods?: string | null;
    allowedKeyPatterns?: string | null;
    blockedKeyPatterns?: string | null;
  };
  access: AccessPolicy;
}

export function assertServerStoragePolicy(
  policy: AccessPolicy,
  allowed: string[],
  blocked: string[],
) {
  // Sync key prefix/pattern rules cannot authorize namespace-wide listings of backend data.
  if (policy.readPrefixes.length || policy.writePrefixes.length || allowed.length || blocked.length)
    throw new ForbiddenException("Use a dedicated backend key without sync key restrictions");
}

export function serverStorageOwner(request: StoragePrincipal): string {
  return JSON.stringify([request.apiKey.tenantId ?? null, request.access.projectId]);
}
