import "reflect-metadata";
import { mutualTls } from "./mutual-tls";
import { originAllowed } from "./cors";
import { OperationsService } from "./domains/analytics/operations.service";
import { metrics } from "./domains/metrics/metrics.service";
import { proxyTrust } from "./trusted-proxy";
// Modules
import { AppModule } from "@root/app.module";
import { DistributedSocketAdapter } from "./distributed-socket.adapter";
// Filters
import { GlobalExceptionFilter } from "@root/filters";
// Interceptors
import { getHeader, SystemLogger } from "@usex/sync-store-utils";
// Utilities
import helmet from "helmet";
import { NestFactory } from "@nestjs/core";
import { ClsMiddleware } from "nestjs-cls";
import compression from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ConfigService } from "@nestjs/config";
import { useContainer } from "class-validator";
import { Logger, ValidationPipe } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { assignMetadata } from "@root/utils/assign-metadata.util";
import { helmetConfig, initSwagger, validationPipeOptions } from "@root/utils";
import { createUniqueId, setNodeProcessTitle, setupSignals } from "@usex/sync-store-utils";
// Constants
import { TRACE_ID_TOKEN_HEADER } from "@root/constants";
// Enums
import { HttpStatus, VersioningType } from "@nestjs/common";
// Types
import type { FastifyRequest } from "fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

process.on("warning", (warning): void => {
  const ignoredWarnings: Set<string> = new Set([
    "ExperimentalWarning",
    "DeprecationWarning",
    "Warning",
    "UnhandledPromiseRejectionWarning",
    "MaxListenersExceededWarning",
    "TimeoutNegativeWarning",
  ]);

  if (!ignoredWarnings.has(warning.name)) {
    // Only log warnings not in the ignored set
    console.warn(warning.name, warning.message);
  }
});

async function bootstrap() {
  try {
    const fastifyAdapter = new FastifyAdapter({
      ...mutualTls(),
      ignoreDuplicateSlashes: true,
      ignoreTrailingSlash: true,
      maxParamLength: 500,
      caseSensitive: true,
      return503OnClosing: true,
      forceCloseConnections: "idle",
      allowUnsafeRegex: false,
      requestTimeout: 60000,
      requestIdHeader: TRACE_ID_TOKEN_HEADER,
      requestIdLogLabel: "requestId",
      trustProxy: proxyTrust(),
      genReqId(req: any) {
        return getHeader(req.headers, TRACE_ID_TOKEN_HEADER) as string;
      },
    });

    const app = await NestFactory.create<NestFastifyApplication>(AppModule, fastifyAdapter, {
      bodyParser: true,
      abortOnError: false,
      bufferLogs: true,
      forceCloseConnections: false,
      autoFlushLogs: true,
      logger: SystemLogger("Sync-Store", {
        forceConsole: false,
      }),
    });
    app.enableShutdownHooks();
    app.flushLogs();

    const logger = new Logger("Bootstrap");
    const configService = app.get(ConfigService);
    if (process.env.REDIS_URL) {
      const sockets = new DistributedSocketAdapter(app);
      await sockets.connect(process.env.REDIS_URL, process.env.SOCKET_IO_PREFIX || "sync-store");
      app.useWebSocketAdapter(sockets);
    }

    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: "1",
    });
    app.enableCors({
      // Read per request, so a change in the dashboard settings applies without a restart.
      origin: (
        origin: string | undefined,
        callback: (error: Error | null, allow: boolean) => void,
      ) => callback(null, originAllowed(origin)),
      credentials: false,
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowedHeaders: [
        "Idempotency-Key",
        "X-Branch",
        "Content-Type",
        "Authorization",
        "X-API-KEY",
        "X-API-KEY-SCOPE",
        "X-Requested-With",
        "X-User-Id",
        "X-Instance-Id",
        // Model Context Protocol clients that run in a browser
        "Mcp-Protocol-Version",
        "Mcp-Method",
        "Mcp-Name",
        "Mcp-Session-Id",
        "Last-Event-ID",
      ],
      exposedHeaders: [
        "Content-Type",
        "Authorization",
        "X-API-KEY",
        "X-API-KEY-SCOPE",
        "X-Requested-With",
        "X-User-Id",
        "X-Instance-Id",
      ],
      maxAge: 3600,
    });

    useContainer(app.select(AppModule), { fallbackOnErrors: true });

    const fastify = app.getHttpAdapter().getInstance();
    fastify.addContentTypeParser(
      "application/scim+json",
      { parseAs: "string" },
      fastify.getDefaultJsonParser("error", "error"),
    );
    if (process.env.SYNC_TRANSPORT_KEY_FILE) {
      const { registerEncryptedTransport } = await import("./transport/gateway");
      await registerEncryptedTransport(fastify, process.env.SYNC_TRANSPORT_KEY_FILE);
    }
    const operations = app.get(OperationsService);
    metrics.instrument(fastify);
    fastify.addHook("onResponse", async (request: any, reply: any) => {
      if (!request.metricsIdentity) return;
      void operations.record(
        {
          httpRequests: 1,
          httpErrors: reply.statusCode >= 400 ? 1 : 0,
          http429: reply.statusCode === 429 ? 1 : 0,
        },
        request.metricsIdentity,
      );
    });
    fastify
      .addHook("onError", (_, reply) => {
        reply.status(500).header("content-type", "application/json").send({
          message: "Internal Server Error",
          status: HttpStatus.INTERNAL_SERVER_ERROR,
        });
      })
      .addHook("onRequest", async (_, reply) => {
        // Set CORS headers for private network access
        // This is necessary for browsers to allow requests from private networks
        // See: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Access-Control-Allow-Private-Network
        reply.header("Access-Control-Allow-Private-Network", "true");
      });

    app.use(
      new ClsMiddleware({
        saveReq: true,
        saveRes: true,
        generateId: true,
        idGenerator: (req: FastifyRequest) => {
          const requestId = (req.headers[TRACE_ID_TOKEN_HEADER] as string) ?? createUniqueId();
          req.headers[TRACE_ID_TOKEN_HEADER] = requestId;

          return requestId;
        },
        async setup(cls, context) {
          await assignMetadata(cls, context, true);
        },
      }).use,
    );

    // Temporarily disable compression to fix Swagger UI Content-Length mismatch
    await app.register(compression, {
      encodings: ["br", "gzip", "deflate"],
      requestEncodings: ["br", "gzip", "deflate"],
      threshold: 1024,
      inflateIfDeflated: false,
      removeContentLengthHeader: true,
      global: false,
      customTypes: /^(application\/(json|xml)|text\/(plain|html))$/,
      zlibOptions: {
        level: 6,
      },
    });

    // Set global prefix; the MCP and Prometheus endpoints stay at /mcp and /metrics on the API origin
    app.setGlobalPrefix("api", { exclude: ["mcp", "metrics"] });

    // Use global exception filter
    app.useGlobalFilters(new GlobalExceptionFilter());

    // Enable validation pipes
    app.useGlobalPipes(new ValidationPipe(validationPipeOptions));

    // Enable Helmet for security headers
    app.use(helmet(helmetConfig));

    const dashboardRoot = resolve(process.cwd(), "../dashboard/dist");
    if (existsSync(dashboardRoot)) {
      await app.register(fastifyStatic, {
        root: dashboardRoot,
        prefix: "/dashboard/",
        index: "index.html",
      });
      fastify.get("/dashboard", async (_, reply) => reply.sendFile("index.html"));
      // Client routes must survive direct navigation and refresh in the packaged API.
      fastify.get<{ Params: { section: string } }>(
        "/dashboard/:section",
        async (request, reply) => {
          if (request.params.section.includes(".")) return reply.code(404).send();
          return reply.sendFile("index.html");
        },
      );
    }

    setupSignals(logger, async () => {
      app.flushLogs();

      if (configService.get<boolean>("env.isProduction")) {
        await app.close();

        process.exit(0);
      } else {
        await app.close();
      }
    });

    process
      .on("uncaughtException", (error: Error) => {
        logger.error(`uncaughtException: ${error.message}`, error.stack ?? "");
      })
      .on("unhandledRejection", (reason, promise) => {
        logger.fatal(`Unhandled Rejection for reason: ${reason}`);

        promise.catch(() => {
          process.exit(0);
        });
      });

    initSwagger(app);

    // Start the server
    const port = configService.get<number>("port") || 3000;
    logger.log(`Starting application on port ${port}...`);
    await app.listen(port, "0.0.0.0");

    setNodeProcessTitle(process.cwd(), {
      port,
      customTitle: "Sync-Store API",
    });

    const origin = await app.getUrl();
    const appUrl = process.env.SYNC_TLS_CERT ? origin.replace(/^http:/, "https:") : origin;
    logger.log(`Application is running on: ${appUrl}/api/v1`);
    logger.log(`Swagger documentation is available at: ${appUrl}/api/docs`);
    logger.log(`Swagger JSON: ${appUrl}/api/docs/openapi.json`);
    logger.log(`Swagger YAML: ${appUrl}/api/docs/openapi.yaml`);
  } catch (e) {
    console.error("Error starting the application:", e);
    process.exitCode = 1;
  }
}

void bootstrap();
