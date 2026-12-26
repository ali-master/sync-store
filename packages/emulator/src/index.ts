import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store-sdk/server";
export type Snapshot = {
  kv: [string, unknown][];
  queues: [string, unknown[]][];
  objects: [string, unknown][];
};
export function emulator(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    fixture: () => client.adminService<Snapshot>(namespace, "emulator", "fixture", {}),
    validate: (input: Snapshot) =>
      client.adminService<{ bytes: number; keys: number; jobs: number; objects: number }>(
        namespace,
        "emulator",
        "validate",
        input,
      ),
  };
}
export function createEmulator(seed: Snapshot = { kv: [], queues: [], objects: [] }) {
  const data = structuredClone(seed),
    kv = new Map(data.kv),
    queues = new Map(data.queues),
    objects = new Map(data.objects);
  let offline = false,
    failures = 0;
  function check() {
    if (offline) throw Error("Offline");
    if (failures > 0) {
      failures--;
      throw Error("Simulated failure");
    }
  }
  return {
    offline(value: boolean) {
      offline = value;
    },
    failNext(count = 1) {
      if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Invalid failure count");
      failures = count;
    },
    restore(snapshot: Snapshot) {
      const copy = structuredClone(snapshot);
      const nextKV = new Map(copy.kv),
        nextQueues = new Map(copy.queues),
        nextObjects = new Map(copy.objects);
      if ([...nextQueues.values()].some((q) => !Array.isArray(q)))
        throw new TypeError("Invalid queue");
      kv.clear();
      queues.clear();
      objects.clear();
      for (const [key, value] of nextKV) kv.set(key, value);
      for (const [key, value] of nextQueues) queues.set(key, value);
      for (const [key, value] of nextObjects) objects.set(key, value);
    },
    get(key: string) {
      check();
      return structuredClone(kv.get(key));
    },
    put(key: string, value: unknown) {
      check();
      kv.set(key, structuredClone(value));
    },
    send(name: string, value: unknown) {
      check();
      const queue = queues.get(name) ?? [];
      queue.push(structuredClone(value));
      queues.set(name, queue);
    },
    receive(name: string) {
      check();
      return queues.get(name)?.shift();
    },
    update(id: string, reducer: (previous: unknown) => unknown) {
      check();
      const next = reducer(structuredClone(objects.get(id)));
      objects.set(id, structuredClone(next));
      return next;
    },
    snapshot(): Snapshot {
      return structuredClone({ kv: [...kv], queues: [...queues], objects: [...objects] });
    },
  };
}
