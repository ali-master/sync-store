import * as A from "@automerge/automerge";
import type { SyncStore } from "@usex/sync-store";

type Storage = Pick<SyncStore, "setItem" | "getItem" | "getAllKeys" | "on">;
const maxBytes = 64 * 1024;

function encode(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** One immutable storage key per edit allows disconnected replicas to publish independent changes. */
export class CollaborativeDocument<T extends Record<string, unknown>> {
  private doc = A.init<T>();
  private readonly actor = A.getActorId(this.doc);
  private readonly prefix: string;
  private readonly seen = new Set<string>();
  private readonly listeners = new Set<(doc: A.Doc<T>) => void>();
  private readonly unsubscribe: Array<() => void> = [];
  private pending = Promise.resolve();
  private closed = false;

  constructor(
    private readonly store: Storage,
    id: string,
    private readonly onError: (error: Error) => void,
  ) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new TypeError("Invalid document id");
    this.prefix = "collab/" + id + "/";
    this.unsubscribe.push(
      store.on("change", ({ key, newValue }) => {
        if (key && newValue != null) this.receive(key, newValue);
      }),
    );
    // A snapshot refresh may replace many keys without emitting an individual event per edit.
    this.unsubscribe.push(
      store.on("status", ({ ready, state }) => {
        if (ready && state === "synced") this.refresh();
      }),
    );
    this.refresh();
  }

  get value(): A.Doc<T> {
    return this.doc;
  }

  subscribe(listener: (doc: A.Doc<T>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private refresh() {
    for (const key of this.store.getAllKeys()) {
      if (key.startsWith(this.prefix) && !this.seen.has(key))
        this.receive(key, this.store.getItem(key));
    }
  }

  private receive(key: string, value: unknown) {
    if (this.closed || !key.startsWith(this.prefix) || this.seen.has(key)) return;
    try {
      if (typeof value !== "string" || value.length > Math.ceil(maxBytes / 3) * 4)
        throw new Error("Invalid collaborative change size");
      const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
      if (bytes.length > maxBytes || this.prefix + A.decodeChange(bytes).hash !== key)
        throw new Error("Collaborative change hash mismatch");
      [this.doc] = A.applyChanges(this.doc, [bytes]);
      this.seen.add(key);
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    for (const listener of this.listeners) listener(this.doc);
  }

  /** Resolves when the SDK has accepted the change into its local or remote write path. */
  change(edit: A.ChangeFn<T>): Promise<void> {
    const run = this.pending.then(async () => {
      if (this.closed) throw new Error("Document is closed");
      // Fork before editing so a rejected local storage write never advances the visible document.
      const draft = A.clone(this.doc, this.actor);
      const next = A.change(draft, edit);
      if (next === draft) return;
      const bytes = A.getLastLocalChange(next);
      if (!bytes) return;
      if (bytes.length > maxBytes) throw new RangeError("Collaborative change exceeds 64 KiB");
      const key = this.prefix + A.decodeChange(bytes).hash;
      const value = encode(bytes);
      await this.store.setItem(key, value);
      this.receive(key, value);
    });
    this.pending = run.catch(() => {});
    return run;
  }

  close() {
    this.closed = true;
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    this.listeners.clear();
  }
}
