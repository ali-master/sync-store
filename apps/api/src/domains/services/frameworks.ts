import * as z from "zod";
import { operation } from "./operation";
const list = [
  "nestjs",
  "nextjs",
  "fastify",
  "hono",
  "vue",
  "nuxt",
  "svelte",
  "angular",
  "react-native",
] as const;
export const frameworks = {
  setup: operation(
    "admin:read",
    "Choose an application adapter and its credential boundary",
    z.strictObject({ framework: z.enum(list) }),
    { framework: "nextjs" },
    async (_, v) => {
      const server = list.indexOf(v.framework) < 4;
      return {
        package: "@usex/sync-store-" + v.framework,
        server,
        install:
          "bun add '@usex/sync-store-" +
          v.framework +
          "@workspace:*' '@usex/sync-store-sdk@workspace:*'",
        credential: server ? "Server key only" : "Delegated browser session",
        endpoint: "/my-app/sync-session",
      };
    },
  ),
};
