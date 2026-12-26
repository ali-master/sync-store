import { serviceClient, type ServiceOptions } from "@usex/sync-store-sdk";

export type Flag = {
  readonly name: string;
  readonly enabled: boolean;
  readonly percent: number;
  readonly users: readonly string[];
};
export type FlagChange =
  (Omit<Flag, "users"> & { users?: readonly string[] }) | { name: string; remove: true };
export type FlagHead = { branch: string; version: number };
export type FlagCommit = FlagHead & {
  action: "baseline" | "commit" | "branch" | "merge" | "restore";
  parent: number | null;
  mergedFrom?: number;
  restoredFrom?: number;
  message: string;
  at: string;
  actor: string | null;
  operator?: string;
  via: "api" | "admin" | "mcp" | "baseline";
};
export type FlagDelta = {
  name: string;
  action: "added" | "removed" | "modified";
  fields: Array<{
    field: "enabled" | "percent" | "users";
    before: boolean | number | string[] | null;
    after: boolean | number | string[] | null;
  }>;
};
type Page<T> = { items: T[]; next: number | null; total: number };
type Target = { branch: string; expectedVersion: number; message: string };
type Result = FlagHead & { changed: number };

/** Live evaluation always follows main. Checkouts retain their version as other clients write. */
export function featureFlags(options: ServiceOptions) {
  const request = serviceClient(options, "flags");
  const preview = async (version: number, name: string, user?: string) =>
    (await request<{ enabled: boolean }>("preview", { version, name, user })).enabled;
  const commit = (input: Target & { createOnly?: boolean; changes: readonly FlagChange[] }) =>
    request<Result>("commit", input);
  return {
    enabled: async (name: string, user?: string) =>
      (await request<{ enabled: boolean }>("evaluate", { name, user })).enabled,
    save: (name: string, enabled: boolean, percent: number, users: string[] = []) =>
      request<Result & { saved: true }>("save", { name, enabled, percent, users }),
    list: () => request<Flag[]>("list", {}),
    remove: (name: string) => request<Result & { removed: boolean }>("remove", { name }),
    branches: () => request<FlagHead[]>("branches", {}),
    branch: (branch: string, from: number, message = "Create " + branch) =>
      request<Result>("branch", { branch, from, message }),
    commit,
    preview,
    async checkout(ref: string | number = "main", offset = 0) {
      const page = await request<Page<Flag> & FlagHead>("checkout", { ref, offset });
      const { version } = page;
      const items = Object.freeze(
        page.items.map((row) => Object.freeze({ ...row, users: Object.freeze(row.users) })),
      );
      return Object.freeze({
        ...page,
        items,
        enabled: (name: string, user?: string) => preview(version, name, user),
        commit: (message: string, changes: readonly FlagChange[]) => {
          if (typeof ref !== "string")
            throw new Error("Branch from this version before committing");
          return commit({ branch: ref, expectedVersion: version, message, changes });
        },
      });
    },
    history: (filter: { branch?: string; name?: string; before?: number } = {}) =>
      request<{ items: FlagCommit[]; before: number | null }>("history", filter),
    audit: (version: number, offset = 0, name?: string) =>
      request<FlagCommit & Page<FlagDelta>>("audit", { version, offset, name }),
    diff: (from: number, to: number, offset = 0) =>
      request<Page<FlagDelta> & { from: number; to: number }>("diff", { from, to, offset }),
    merge: (input: Target & { source: string; sourceVersion: number }) =>
      request<Result>("merge", input),
    restore: (input: Target & { from: number }) => request<Result>("restore", input),
  };
}
