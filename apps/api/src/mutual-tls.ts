import { readFileSync } from "node:fs";

/** A workload listener only starts once all three trust inputs are present. */
export function mutualTls(env: NodeJS.ProcessEnv = process.env) {
  const { SYNC_TLS_CERT, SYNC_TLS_KEY, SYNC_CLIENT_CA } = env;
  if ([SYNC_TLS_CERT, SYNC_TLS_KEY, SYNC_CLIENT_CA].every((value) => value === undefined))
    return {};
  if (!SYNC_TLS_CERT || !SYNC_TLS_KEY || !SYNC_CLIENT_CA)
    throw new Error("Provide SYNC_TLS_CERT, SYNC_TLS_KEY and SYNC_CLIENT_CA together");
  const bun = process.versions.bun;
  if (bun) {
    const [major, minor] = bun.split(".").map(Number);
    if (major < 1 || (major === 1 && minor < 5))
      throw new Error(
        "The mutual TLS listener requires Bun 1.5 or later for peer certificate access",
      );
  }
  return {
    https: {
      cert: readFileSync(SYNC_TLS_CERT),
      key: readFileSync(SYNC_TLS_KEY),
      ca: readFileSync(SYNC_CLIENT_CA),
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: "TLSv1.3" as const,
    },
  };
}
