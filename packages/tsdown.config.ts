import { defineConfig, type UserConfig } from "tsdown";

export const defaults = {
  cwd: process.cwd(),
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  fixedExtension: false,
  tsconfig: "tsconfig.json",
  dts: { generator: "tsgo" },
  clean: true,
} satisfies UserConfig;

export default defineConfig(defaults);
