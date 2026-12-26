import { workloadCredential } from "../../services/workload-identity";
import { TLSSocket } from "node:tls";
import { enforcePermissions, networkCountry } from "../../services/permissions";
import { ProjectLimits } from "../../services/rate-limiter";
import { inMutation, mutationSession } from "../repositories/mutation-context";
import { assertNamespaceGrant } from "../../server-storage/namespace-grants";
import { assertServerStoragePolicy, isServerStorageScope } from "../../server-storage/access";
import { admitEncryptedExchange, encryptedExchange } from "../../../transport/replay";
import {
  credentialHash,
  previousCredential,
  recordSlotUsage,
  resolveCredential,
} from "../services/key-rotation";
import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  Optional,
} from "@nestjs/common";
import { OperationsService } from "../../analytics/operations.service";
import { metrics } from "../../metrics/metrics.service";
import { Request } from "express";
import { Reflector } from "@nestjs/core";
import type { Socket } from "socket.io";
import { BlockList, isIP } from "node:net";
import { InjectDatabase, type Database } from "@root/modules/db";
import { quotaConsumption } from "../services/quota-window";
import { socketProxyIdentity } from "@root/trusted-proxy";
import {
  accessPolicy,
  permits,
  projectUser,
  branchName,
  versionScope,
} from "../services/access-policy";
import { isContextActive, setContext } from "@root/modules/context/context.storage";

interface ApiKeyRestrictions {
  allowedKeyPatterns: string[];
  blockedKeyPatterns: string[];
  allowedDomains: string[];
  ipRestrictions: string[];
  countryRestrictions: string[];
  restrictionMode: "allow" | "deny";
  maxUsersPerIp?: number;
  maxUsersPerDomain?: number;
  requireHttps: boolean;
  allowedMethods: string[];
  allowedUserAgents: string[];
  blockedUserAgents: string[];
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @InjectDatabase()
    private readonly database: Database,
    private readonly reflector: Reflector = new Reflector(),
    @Optional() private readonly operations?: OperationsService,
    @Optional() private readonly limits?: ProjectLimits,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() === "ws") {
      const ws = context.switchToWs();
      const client = ws.getClient<Socket>();
      if (!client.data.identity) throw new UnauthorizedException("Unauthenticated socket");
      const event = context.getHandler().name;
      const method =
        event === "handleSetItem"
          ? "PUT"
          : event === "handleRemoveItem" || event === "handleClear"
            ? "DELETE"
            : "GET";
      return this.authorizeSocket(client, method, ws.getData());
    }
    const request = context.switchToHttp().getRequest<Request>();
    return this.authorize(
      request,
      this.reflector.getAllAndOverride<string>("required-api-key-scope", [
        context.getHandler(),
        context.getClass(),
      ]),
    );
  }

  /** Apply the same API-key restrictions to socket connections and each storage operation. */
  async authorizeSocket(client: Socket, method = "GET", body: any = {}): Promise<boolean> {
    const auth = client.handshake.auth;
    const userId = auth.userId ?? client.handshake.query.userId;
    const instanceId =
      client.data.identity?.instanceId ?? auth.instanceId ?? client.handshake.query.instanceId;
    if (typeof userId !== "string" || !userId || typeof instanceId !== "string" || !instanceId) {
      throw new UnauthorizedException("User and instance identifiers are required");
    }
    const apiKey =
      auth.apiKey ?? client.handshake.query["api-key"] ?? client.handshake.query.apiKey;
    const proxy = socketProxyIdentity(
      client.handshake.address,
      client.handshake.secure,
      client.handshake.headers,
    );
    const request = {
      headers: {
        ...client.handshake.headers,
        "x-api-key": apiKey,
        "x-branch": client.data.branch ?? auth.branch ?? "main",
        "x-user-id": userId,
        "x-instance-id": instanceId,
      },
      method,
      body,
      params: { key: body?.key },
      query: {},
      protocol: proxy.protocol,
      ip: proxy.ip,
      socket: { remoteAddress: client.handshake.address },
      transport: "socket",
    } as unknown as Request;
    await this.authorize(request);
    const record = (request as any).apiKey;
    client.data.identity = {
      userId: (request as any).storageUserId,
      instanceId,
    };
    client.data.branch = branchName((request.headers as any)["x-branch"]);
    client.data.apiKeyId = record.id;
    client.data.credentialHash = (request as any).credentialHash;
    client.data.sessionExpiresAt = (request as any).clientSession?.expiresAt;
    client.data.access = accessPolicy(record);
    client.data.allowedKeyPatterns = record.allowedKeyPatterns;
    client.data.blockedKeyPatterns = record.blockedKeyPatterns;
    return true;
  }

  /** Reject missing identities and enforce read/write permissions before touching storage. */
  async authorize(
    request: Request,
    requiredScope?: string,
    credential?: string,
    /** False authenticates a transport request without charging it; its operations are charged one by one. */
    meter = true,
  ): Promise<boolean> {
    try {
      const allowed = await this.check(request, requiredScope, credential, meter);
      metrics.authorization(request);
      return allowed;
    } catch (error) {
      metrics.authorization(request, error);
      throw error;
    }
  }

  private async check(
    request: Request,
    requiredScope: string | undefined,
    credential: string | undefined,
    meter: boolean,
  ): Promise<boolean> {
    const backend = isServerStorageScope(requiredScope);
    const apiKey = credential ?? this.extractApiKey(request, !backend);

    if (!apiKey) {
      throw new UnauthorizedException("API key is required");
    }

    const workload = apiKey.startsWith("ss_workload.");
    if (workload && !backend)
      throw new ForbiddenException("Workload credentials require a backend scope");
    // Validate API key exists and is active
    const {
      record: apiKeyRecord,
      session,
      previous,
    } = workload
      ? await workloadCredential(this.database, apiKey, request.socket)
      : await resolveCredential(this.database, apiKey);

    if (!apiKeyRecord || !apiKeyRecord.isActive) {
      throw new UnauthorizedException("Invalid or inactive API key");
    }
    if (session) {
      const delegated =
        requiredScope &&
        [
          "storage:read",
          "storage:write",
          "flags:read",
          "presence:read",
          "presence:write",
          "pubsub:read",
          "pubsub:write",
        ].includes(requiredScope) &&
        request.url?.startsWith("/api/v1/services/");
      if ((requiredScope && !delegated) || request.url?.includes("/client-sessions"))
        throw new ForbiddenException("Client sessions cannot administer or delegate credentials");
      if (
        request.headers["x-user-id"] !== session.userId ||
        (request.headers["x-branch"] ?? "main") !== session.branch
      )
        throw new ForbiddenException("Client session identity does not match");
      (request as any).clientSession = session;
    }
    if (
      apiKeyRecord.tenantId &&
      !(await this.database.orm.tenants
        .where({ id: apiKeyRecord.tenantId, isActive: true })
        .first())
    )
      throw new ForbiddenException("Tenant is inactive");
    if (apiKeyRecord.tenantId && requiredScope && !backend && requiredScope !== "admin")
      throw new ForbiddenException("Use tenant-scoped dashboard reports");
    if (requiredScope) {
      const scopes = JSON.parse(apiKeyRecord.scopes || "[]");
      if (
        !Array.isArray(scopes) ||
        (!scopes.includes(requiredScope) && (backend || !scopes.includes("*")))
      ) {
        throw new ForbiddenException("Required API key scope: " + requiredScope);
      }
    }

    const userId = request.headers["x-user-id"] ?? request.headers["user-id"];
    const instanceId = request.headers["x-instance-id"] ?? request.headers["instance-id"];
    if (typeof userId !== "string" || !userId || typeof instanceId !== "string" || !instanceId) {
      throw new UnauthorizedException("User and instance identifiers are required");
    }
    const reading =
      (backend && requiredScope?.endsWith(":read")) ||
      request.method === "GET" ||
      request.method === "HEAD" ||
      (request.method === "POST" && request.url?.endsWith("/client-sessions"));
    if (reading ? !apiKeyRecord.canRead : !apiKeyRecord.canWrite) {
      throw new ForbiddenException(
        reading ? "Read permission is required" : "Write permission is required",
      );
    }

    // Check expiration
    if (apiKeyRecord.expiresAt && apiKeyRecord.expiresAt < new Date()) {
      throw new UnauthorizedException("API key has expired");
    }

    // Parse restrictions
    const restrictions = this.parseRestrictions(apiKeyRecord);
    const policy = accessPolicy(apiKeyRecord);
    if (session && requiredScope && !Object.hasOwn(policy.backendNamespaces ?? {}, requiredScope))
      throw new ForbiddenException("Explicit namespace grant required");
    assertNamespaceGrant(policy.backendNamespaces, requiredScope, request.params?.namespace);
    if (backend)
      assertServerStoragePolicy(
        policy,
        restrictions.allowedKeyPatterns,
        restrictions.blockedKeyPatterns,
      );
    const branch = branchName(request.headers["x-branch"] ?? "main");
    const scopedUser = projectUser(
      policy.projectId,
      userId,
      apiKeyRecord.tenantId ?? "default",
      branch,
    );
    if (branch !== "main" && !requiredScope) {
      const { owner } = versionScope(scopedUser);
      if (!(await this.database.orm.version_branches.where({ owner, name: branch }).first()))
        throw new ForbiddenException("Branch does not exist");
    }
    if (
      !backend &&
      request.url?.includes("/versioning") &&
      (policy.readPrefixes.length || policy.writePrefixes.length || !apiKeyRecord.canRead)
    )
      throw new ForbiddenException("Versioning requires unrestricted project read access");
    const key = request.params?.key ?? request.body?.key;
    if (
      !backend &&
      request.url?.includes("/history/") &&
      (!apiKeyRecord.canRead || !permits(policy, key, true))
    )
      throw new ForbiddenException("History requires read access to the key");
    if (typeof key === "string" && !permits(policy, key, reading))
      throw new ForbiddenException("Key is outside this API key's permitted prefixes");
    if (
      Array.isArray(request.body?.keys) &&
      request.body.keys.some(
        (key: unknown) => typeof key !== "string" || (key !== "*" && !permits(policy, key, true)),
      )
    )
      throw new ForbiddenException("Subscription is outside permitted prefixes");
    if (
      !key &&
      !reading &&
      policy.writePrefixes.length &&
      !request.url?.endsWith("/client-sessions")
    )
      throw new ForbiddenException("Bulk operations require unrestricted write access");
    if (
      request.url?.includes("/conflicts") &&
      (policy.readPrefixes.length || policy.writePrefixes.length)
    )
      throw new ForbiddenException("Conflict administration requires unrestricted key access");

    if (meter) {
      const connection = request.socket;
      const device =
        connection instanceof TLSSocket && connection.authorized
          ? connection.getPeerCertificate()?.fingerprint256?.replaceAll(":", "").toLowerCase()
          : undefined;
      const operator = (request as Request & { auditOperator?: string }).auditOperator;
      await enforcePermissions(
        this.database,
        JSON.stringify([apiKeyRecord.tenantId ?? null, policy.projectId]),
        {
          principal: operator ? "sso:" + operator : apiKeyRecord.id,
          scope: requiredScope ?? (reading ? "sync:read" : "sync:write"),
          targetNamespace: backend ? request.params?.namespace : undefined,
          key:
            (requiredScope?.startsWith("kv:") ||
              (!requiredScope && request.url?.startsWith("/api/v1/item/"))) &&
            typeof request.params?.key === "string"
              ? request.params.key
              : undefined,
          ip: request.ip,
          country: networkCountry(request.ip),
          hour: new Date().getUTCHours(),
          device,
        },
      );
    }

    // Validate all restrictions
    await this.validateRestrictions(request, restrictions, apiKeyRecord.id);

    const envelope = encryptedExchange.getStore();
    if (envelope) await admitEncryptedExchange(this.database.native, envelope);

    // Check rate limits and quotas
    const dimensions = {
      tenantId: apiKeyRecord.tenantId ?? "default",
      project: policy.projectId,
      apiKeyId: apiKeyRecord.id,
    };
    if (!requiredScope || backend) (request as any).metricsIdentity = dimensions;
    try {
      if (meter && (requiredScope !== "admin" || (request as any).transport === "mcp")) {
        await this.limits?.check(
          JSON.stringify([apiKeyRecord.tenantId ?? null, policy.projectId]),
          {
            project: policy.projectId,
            key: apiKeyRecord.id,
            user: scopedUser,
            ip: request.ip,
            namespace: request.params?.namespace,
            tool: (request as any).mcpName,
          },
        );
      }
      if (meter) {
        const charge = () => this.consumeQuota(apiKeyRecord.id, apiKeyRecord.key);
        if (previous || JSON.parse(apiKeyRecord.metadata || "{}").tracksKeyRotation) {
          await inMutation(this.database, async () => {
            await recordSlotUsage(
              this.database.native,
              apiKeyRecord.id,
              apiKeyRecord.key,
              previous?.hash,
            );
            await charge();
          });
        } else await charge();
      }
      if (meter && (!requiredScope || backend))
        void this.operations?.record(
          { admitted: 1, [reading ? "reads" : "writes"]: 1 },
          dimensions,
        );
    } catch (error) {
      if ((!requiredScope || backend) && error instanceof ForbiddenException)
        void this.operations?.record({ quotaRejections: 1 }, dimensions);
      throw error;
    }

    // Update usage statistics

    // Store API key info in request context
    (request as any).credentialHash = previous?.hash ?? credentialHash(apiKeyRecord.key);
    (request as any).apiKey =
      previous && !session
        ? {
            ...apiKeyRecord,
            key: apiKey,
            expiresAt: new Date(
              Math.min(previous.expiresAt.getTime(), apiKeyRecord.expiresAt?.getTime() ?? Infinity),
            ),
          }
        : apiKeyRecord;
    (request as any).access = policy;
    (request as any).storageUserId = scopedUser;
    if (isContextActive()) setContext("userId", scopedUser);

    return true;
  }

  /** Recheck current credentials and read policy before dispatching a queued event. */
  async canReceive(data: any, key: string): Promise<boolean> {
    if (!data.apiKeyId || !data.credentialHash) return false;
    if (data.sessionExpiresAt && data.sessionExpiresAt <= Date.now()) return false;
    const record = await this.database.orm.api_keys.where({ id: data.apiKeyId }).first();
    return Boolean(
      record &&
      (!record.tenantId ||
        (await this.database.orm.tenants.where({ id: record.tenantId, isActive: true }).first())) &&
      record.isActive &&
      record.canRead &&
      (!record.expiresAt || record.expiresAt > new Date()) &&
      (credentialHash(record.key) === data.credentialHash ||
        (await previousCredential(this.database.native, { hash: data.credentialHash }))?.id ===
          record.id) &&
      permits(accessPolicy(record), key, true),
    );
  }

  private extractApiKey(request: Request, allowQuery = true): string | null {
    // Check Authorization header (Bearer token)
    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      return authHeader.substring(7);
    }

    // Check X-API-Key header
    const apiKeyHeader = (request.headers["x-api-key"] ?? request.headers["api-key"]) as string;
    if (apiKeyHeader) {
      return apiKeyHeader;
    }

    // Check query parameter
    const apiKeyQuery = allowQuery && (request.query["api_key"] as string);
    if (apiKeyQuery) {
      return apiKeyQuery;
    }

    return null;
  }

  private parseRestrictions(apiKeyRecord: any): ApiKeyRestrictions {
    return {
      allowedKeyPatterns: JSON.parse(apiKeyRecord.allowedKeyPatterns || "[]"),
      blockedKeyPatterns: JSON.parse(apiKeyRecord.blockedKeyPatterns || "[]"),
      allowedDomains: JSON.parse(apiKeyRecord.websiteOrigins || "[]"),
      ipRestrictions: JSON.parse(apiKeyRecord.ipRestrictions || "[]"),
      countryRestrictions: JSON.parse(apiKeyRecord.countryRestrictions || "[]"),
      restrictionMode: apiKeyRecord.restrictionMode || "allow",
      maxUsersPerIp: apiKeyRecord.maxUsersPerIp,
      maxUsersPerDomain: apiKeyRecord.maxUsersPerDomain,
      requireHttps: apiKeyRecord.requireHttps || false,
      allowedMethods: JSON.parse(apiKeyRecord.allowedMethods || '["GET", "POST"]'),
      allowedUserAgents: JSON.parse(apiKeyRecord.allowedUserAgents || "[]"),
      blockedUserAgents: JSON.parse(apiKeyRecord.blockedUserAgents || "[]"),
    };
  }

  private async validateRestrictions(
    request: Request,
    restrictions: ApiKeyRestrictions,
    apiKeyId: string,
  ): Promise<void> {
    // Check HTTPS requirement
    if (restrictions.requireHttps && request.protocol !== "https") {
      throw new ForbiddenException("HTTPS is required for this API key");
    }

    // Check HTTP methods
    if (
      restrictions.allowedMethods.length > 0 &&
      !restrictions.allowedMethods.includes(request.method)
    ) {
      throw new ForbiddenException(`HTTP method ${request.method} is not allowed for this API key`);
    }

    // Check user agent restrictions
    const userAgent = request.headers["user-agent"] || "";
    for (const pattern of restrictions.blockedUserAgents) {
      if (this.matchesPattern(userAgent, pattern)) {
        throw new ForbiddenException("User agent is blocked");
      }
    }

    if (restrictions.allowedUserAgents.length > 0) {
      const isAllowed = restrictions.allowedUserAgents.some((pattern) =>
        this.matchesPattern(userAgent, pattern),
      );
      if (!isAllowed) {
        throw new ForbiddenException("User agent is not allowed");
      }
    }

    // Check domain restrictions
    const origin = request.headers.origin || request.headers.referer || "";
    if (restrictions.allowedDomains.length > 0) {
      const isAllowed = restrictions.allowedDomains.some((domain) =>
        this.matchesDomain(origin, domain),
      );
      if (!isAllowed) {
        throw new ForbiddenException("Domain is not allowed");
      }
    }

    // Check IP restrictions
    const clientIp = this.getClientIp(request);
    if (restrictions.ipRestrictions.length > 0) {
      const isAllowed =
        restrictions.restrictionMode === "allow"
          ? restrictions.ipRestrictions.some((ip) => this.matchesIp(clientIp, ip))
          : !restrictions.ipRestrictions.some((ip) => this.matchesIp(clientIp, ip));

      if (!isAllowed) {
        throw new ForbiddenException("IP address is not allowed");
      }
    }

    if (restrictions.countryRestrictions.length > 0) {
      throw new ForbiddenException("Country restrictions require a configured GeoIP provider");
    }

    // Check user limits per IP and domain
    if (restrictions.maxUsersPerIp || restrictions.maxUsersPerDomain) {
      await this.checkUserLimits(request, restrictions, apiKeyId);
    }

    // Check key pattern restrictions for storage keys
    const storageKey = this.extractStorageKey(request);
    if (storageKey) {
      await this.validateKeyPatterns(storageKey, restrictions);
    }
  }

  private matchesPattern(value: string, pattern: string): boolean {
    // Convert wildcard pattern to regex
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    const regex = new RegExp("^" + escaped + "$", "i");
    return regex.test(value);
  }

  private matchesDomain(origin: string, allowedDomain: string): boolean {
    if (!origin) return false;

    try {
      const url = new URL(origin);
      const hostname = url.hostname;

      // Support wildcard domains like *.example.com
      if (allowedDomain.startsWith("*")) {
        const domain = allowedDomain.substring(1);
        return hostname.endsWith(domain);
      }

      return hostname === allowedDomain;
    } catch {
      return false;
    }
  }

  /** Match actual CIDR boundaries instead of accepting addresses with a similar text prefix. */
  private matchesIp(clientIp: string, allowedIp: string): boolean {
    if (allowedIp === "*") return true;
    const address = clientIp.replace(/^::ffff:/, "");
    const family = isIP(address);
    if (!family) return false;
    if (!allowedIp.includes("/")) return address === allowedIp;
    const [network, prefix] = allowedIp.split("/");
    const type = family === 4 ? "ipv4" : "ipv6";
    const bits = Number(prefix);
    if (
      isIP(network) !== family ||
      !Number.isInteger(bits) ||
      bits < 0 ||
      bits > (family === 4 ? 32 : 128)
    )
      return false;
    const list = new BlockList();
    list.addSubnet(network, bits, type);
    return list.check(address, type);
  }

  private getClientIp(request: Request): string {
    return (request.ip ||
      request.connection?.remoteAddress ||
      request.socket?.remoteAddress ||
      "127.0.0.1") as string;
  }

  private async checkUserLimits(
    request: Request,
    restrictions: ApiKeyRestrictions,
    _apiKeyId: string,
  ): Promise<void> {
    const clientIp = this.getClientIp(request);
    const origin = request.headers.origin || "";

    if (restrictions.maxUsersPerIp) {
      // Count unique users from this IP in the last 24 hours
      const uniqueUsers = await this.database.native
        .collection("sync_sessions")
        .distinct("userId", {
          ipAddress: clientIp,
          connectedAt: { $gte: new Date(Date.now() - 86_400_000) },
        });

      if (uniqueUsers.length >= restrictions.maxUsersPerIp) {
        throw new ForbiddenException(
          `Maximum users per IP (${restrictions.maxUsersPerIp}) exceeded`,
        );
      }
    }

    if (restrictions.maxUsersPerDomain && origin) {
      try {
        const domain = new URL(origin).hostname;

        const uniqueUsers = await this.database.native
          .collection("sync_sessions")
          .find(
            {
              connectedAt: { $gte: new Date(Date.now() - 86_400_000) },
            },
            { projection: { userId: 1, userAgent: 1 } },
          )
          .toArray();

        // Filter by domain (simplified - would need better domain extraction)
        const domainUsers = uniqueUsers.filter((session) => session.userAgent?.includes(domain));

        if (domainUsers.length >= restrictions.maxUsersPerDomain!) {
          throw new ForbiddenException(
            `Maximum users per domain (${restrictions.maxUsersPerDomain}) exceeded`,
          );
        }
      } catch (error) {
        if (error instanceof ForbiddenException) throw error;
        throw new ForbiddenException("Invalid origin");
      }
    }
  }

  private extractStorageKey(request: Request): string | null {
    // Extract key from URL params or body
    const key = request.params?.key || request.body?.key;
    return key || null;
  }

  private async validateKeyPatterns(
    storageKey: string,
    restrictions: ApiKeyRestrictions,
  ): Promise<void> {
    // Check blocked patterns first
    for (const pattern of restrictions.blockedKeyPatterns) {
      if (this.matchesPattern(storageKey, pattern)) {
        throw new ForbiddenException(
          `Storage key '${storageKey}' matches blocked pattern '${pattern}'`,
        );
      }
    }

    // Check allowed patterns
    if (restrictions.allowedKeyPatterns.length > 0) {
      const isAllowed = restrictions.allowedKeyPatterns.some((pattern) =>
        this.matchesPattern(storageKey, pattern),
      );
      if (!isAllowed) {
        throw new ForbiddenException(
          `Storage key '${storageKey}' does not match any allowed patterns`,
        );
      }
    }
  }

  /** Checks all quotas and increments counters in one atomic document update. */
  private async consumeQuota(apiKeyId: string, currentSecret: string): Promise<void> {
    const { filter, update } = quotaConsumption();
    const result = await this.database.native
      .collection<{ _id: string; key: string; isActive: boolean }>("api_keys")
      .updateOne({ _id: apiKeyId, key: currentSecret, isActive: true, ...filter }, update, {
        session: mutationSession.getStore(),
      });
    if (result.matchedCount !== 1)
      throw new ForbiddenException("API key quota exceeded or credential changed");
  }
}
