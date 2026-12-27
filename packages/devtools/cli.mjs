#!/usr/bin/env node
import { run } from "./dist/cli.mjs";
try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Unable to inspect trace");
  process.exitCode = 2;
}
