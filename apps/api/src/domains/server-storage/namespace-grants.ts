import { BadRequestException, ForbiddenException } from "@nestjs/common";

export const dataScopes = [
  "kv:read",
  "kv:write",
  "durable-objects:read",
  "durable-objects:write",
  "queue:send",
  "queue:consume",
  "storage:write",
  "storage:read",
  "schema:write",
  "schema:read",
  "rate-limiter:write",
  "dead-letters:write",
  "dead-letters:read",
  "flags:write",
  "secrets:read",
  "secrets:write",
  "edge:read",
  "database:read",
  "database:write",
  "search:read",
  "search:write",
  "vector:read",
  "vector:write",
  "memory:read",
  "memory:write",
  "plugin-sdk:read",
  "experiments:write",
  "flags:read",
  "scheduler:write",
  "scheduler:read",
  "webhooks:write",
  "webhooks:read",
  "presence:write",
  "presence:read",
  "pubsub:write",
  "pubsub:read",
  "locks:write",
  "locks:read",
  "cache:write",
  "cache:read",
] as const;
export type DataScope = (typeof dataScopes)[number];
export type NamespaceGrants = Partial<Record<DataScope, string[]>>;

export function isServerStorageScope(scope: unknown): scope is DataScope {
  return dataScopes.some((candidate) => candidate === scope);
}

/** Each present scope is limited to exact, case-sensitive namespace names. */
export function validateNamespaceGrants(input: unknown): NamespaceGrants {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new BadRequestException("Expected backend namespace grants by scope");
  const grants: NamespaceGrants = {};
  for (const [scope, names] of Object.entries(input)) {
    if (
      !isServerStorageScope(scope) ||
      !Array.isArray(names) ||
      !names.length ||
      names.length > 100
    )
      throw new BadRequestException("Invalid namespace list for backend scope");
    const pattern = scope.startsWith("kv:")
      ? /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
      : /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
    if (names.some((name) => typeof name !== "string" || !pattern.test(name)))
      throw new BadRequestException("Invalid backend storage namespace");
    grants[scope] = [...new Set<string>(names)];
  }
  return grants;
}

export function assertNamespaceGrant(
  grants: NamespaceGrants | undefined,
  scope: string | undefined,
  namespace: unknown,
) {
  if (!grants || !Object.keys(grants).length || !scope) return;
  if (!isServerStorageScope(scope))
    throw new ForbiddenException("Namespace-restricted keys cannot use administrative scopes");
  if (
    Object.hasOwn(grants, scope) &&
    !(typeof namespace === "string" && grants[scope]?.includes(namespace))
  )
    throw new ForbiddenException("Namespace is outside this API key's permissions");
}
