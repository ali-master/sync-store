import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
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
