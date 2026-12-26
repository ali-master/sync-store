import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Page = {
  next: number;
  more: boolean;
  digest: string;
  entries: { seq: number; event: string; signature: string; digest: string; previous: string }[];
};
export function audit(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    verify: (input: { after: number }) =>
      client.adminService<Page>(namespace, "audit", "verify", input),
    archive: (input: { after: number }) =>
      client.adminService<{ key: string; next: number }>(namespace, "audit", "archive", input),
  };
}

/** Forward a verified segment. Persist the returned checkpoint only after the sink acknowledges it. */
export async function forwardAudit(
  client: ReturnType<typeof audit>,
  checkpoint: { seq: number; digest: string },
  deliver: (event: Page["entries"][number]) => Promise<void>,
) {
  const page = await client.verify({ after: checkpoint.seq });
  let previous = checkpoint.digest,
    seq = checkpoint.seq;
  for (const entry of page.entries) {
    if (entry.previous !== previous || entry.seq !== ++seq)
      throw new Error("Discontinuous audit log");
    previous = entry.digest;
  }
  if (page.digest !== previous || page.next !== seq) throw new Error("Invalid audit checkpoint");
  for (const entry of page.entries) await deliver(entry);
  return { seq, digest: previous, more: page.more };
}
