import { serviceClient, type ServiceOptions } from "@usex/sync-store-sdk";

export function objectStorage(options: ServiceOptions) {
  const request = serviceClient(options, "storage");
  return {
    list: (cursor?: string) =>
      request<{ items: { name: string; size: number }[]; cursor?: string }>("list", { cursor }),
    download: (name: string) => request<{ url: string }>("download", { name }),
    upload: (name: string) => request<{ url: string }>("upload", { name }),
    begin: (name: string) => request<{ uploadId: string }>("begin", { name }),
    part: (name: string, uploadId: string, number: number) =>
      request<{ url: string }>("part", { name, uploadId, number }),
    complete: (name: string, uploadId: string, parts: { number: number; etag: string }[]) =>
      request("complete", { name, uploadId, parts }),
    abort: (name: string, uploadId: string) => request("abort", { name, uploadId }),
    remove: (name: string) => request("remove", { name }),
  };
}
