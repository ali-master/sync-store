import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Widget = {
  name: string;
  version: number;
  widget: "number" | "percent";
  program: ["add" | "subtract" | "multiply", number][];
};
export function pluginSdk(options: ServerStorageOptions & { namespace: string }) {
  const client = new ServerStorageClient(options);
  const namespace = options.namespace;
  return {
    revoke: (input: { name: string; version: number }) =>
      client.adminService<{ revoked: boolean }>(namespace, "plugin-sdk", "revoke", input),
    list: () =>
      client.adminService<(Pick<Widget, "name" | "version" | "widget"> & { revokedAt?: string })[]>(
        namespace,
        "plugin-sdk",
        "list",
        {},
      ),
    register: (input: Widget & { signature: string }) =>
      client.adminService<{ name: string; version: number }>(
        namespace,
        "plugin-sdk",
        "register",
        input,
      ),
    run: (input: { name: string; version: number; value: number }) =>
      client.request<{ widget: string; value: number }>(
        "POST",
        "/services/" + encodeURIComponent(namespace) + "/plugin-sdk/run",
        input,
      ),
  };
}
import { sign, type KeyObject } from "node:crypto";
export function signWidget(widget: Widget, key: KeyObject) {
  const data = JSON.stringify([
    "sync-store-plugin-v1",
    widget.name,
    widget.version,
    widget.widget,
    widget.program,
  ]);
  return { ...widget, signature: sign(null, Buffer.from(data), key).toString("base64") };
}
