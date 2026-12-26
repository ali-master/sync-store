import { defineConfig } from "tsdown";
import { defaults } from "../tsdown.config.ts";
import { resolve } from "node:path";

export default defineConfig((options) => ({
  ...defaults,
  deps: {
    neverBundle: [
      "@nestjs/common",
      "@nestjs/core",
      "@nestjs/microservices",
      "@nestjs/websockets",
      "cache-manager",
      "class-transformer",
      "class-validator",
      "fastify-swagger",
      "@fastify/swagger",
      "prisma",
      "rxjs",
      "nestjs-prisma",
      "reflect-metadata",
      "effect",
      "@nestjs/terminus",
      "@nestjs/swagger",
    ],
  },
  target: "esnext",
  sourcemap: true,
  minify: !options.watch,
  platform: "node",
  banner: {
    js: `
// ----------------------------------------------------------
// @usex/sync-store-utils
// A comprehensive utility library for Node.js/NestJS services
//
// License: Proprietary - © Sync Store, All Rights Reserved
//
// Author:     Ali Torki <ali_4286@live.com>
//
// ----------------------------------------------------------
  `,
  },
  tsconfig: resolve(import.meta.dirname, options.watch ? "tsconfig.json" : "tsconfig.build.json"),
}));
