import { defineConfig } from "tsdown";
import { defaults } from "../tsdown.config.ts";

export default defineConfig({
  ...defaults,
  entry: ["src/index.ts", "src/react.ts", "src/advanced.ts", "src/server.ts"],
  sourcemap: true,
  minify: true,
  target: "es2020",
  // ohttp publishes an import-only entry. Bundle it for CommonJS consumers.
  deps: { alwaysBundle: ["@hpke/ohttp"], neverBundle: ["socket.io-client", "react"] },
});
