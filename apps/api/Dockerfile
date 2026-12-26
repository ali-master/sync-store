ARG BUN_VERSION=1.4.5
FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts
RUN bun run --cwd apps/api db:generate
RUN bun run --cwd apps/api db:check-migrations
RUN bun run --cwd packages/utils build && bun run --cwd packages/client-sdk build && bun run --cwd apps/api build

FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS runtime-deps
WORKDIR /app
ARG TARGETARCH
COPY . .
# The init service needs Prisma; frontend/build/release tooling is not needed at runtime.
RUN cpu="$TARGETARCH"; if [ "$cpu" = "amd64" ]; then cpu=x64; fi; \
    bun install --frozen-lockfile --ignore-scripts --production --filter @usex/sync-store-api --filter @usex/sync-store-utils --cpu="$cpu"
COPY --from=build /app/apps/api/dist /app/apps/api/dist
COPY --from=build /app/apps/api/src/modules/db/contract.json /app/apps/api/src/modules/db/contract.json
COPY --from=build /app/apps/api/src/modules/db/contract.d.ts /app/apps/api/src/modules/db/contract.d.ts
COPY --from=build /app/apps/dashboard/dist /app/apps/dashboard/dist
COPY --from=build /app/packages/utils/dist /app/packages/utils/dist
# Keep the API tools, compiled dashboard and workspace dependency links only.
RUN rm -rf /app/venv /app/apps/docs /app/examples /app/scripts /app/docs /app/docker /app/assets \
    /app/apps/dashboard/src /app/apps/dashboard/public /app/packages/client-sdk \
    /app/packages/static-analyzer /app/apps/api/test /app/share
# Dependency source maps are only needed for debugging third-party source.
RUN find /app/node_modules -type f -name '*.map' -delete

FROM oven/bun:${BUN_VERSION}-slim
WORKDIR /app
COPY --from=runtime-deps --chown=bun:bun /app/ /app/
ENV NODE_ENV=production
ENV PORT=3000
USER bun
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["bun", "--tsconfig-override", "tsconfig.runtime.json", "dist/main.js"]
