import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/react.ts", "src/advanced.ts", "src/server.ts"],
  format: ["cjs", "esm"],
  dts: true,
  splitting: true,
  sourcemap: true,
  clean: true,
  minify: true,
  target: "es2020",
  outDir: "dist",
  // ohttp publishes an import-only entry. Bundle it in the optional crypto chunk for CommonJS consumers.
  noExternal: ["@hpke/ohttp"],
  external: ["socket.io-client", "react"],
});
