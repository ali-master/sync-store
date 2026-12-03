import { afterEach, expect, spyOn, test, mock } from "bun:test";
import { DurableObjects, ServerStorageError } from "../src";

const objects = () =>
  new DurableObjects({
    serverUrl: "https://objects.example",
    apiKey: "test-key",
  }).namespace<number>("counters");
const snapshot = (version: number, value: number | null) => ({
  id: "views",
  version,
  exists: version > 0,
  value,
  updatedAt: null,
});
afterEach(() => mock.restore());

test("a conflicting write rereads state and reruns the local handler", async () => {
  const calls: string[] = [];
  let version = 0;
  const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    calls.push(request.method);
    expect(new URL(request.url).pathname).toBe("/api/v1/durable-objects/counters/objects/views");
    if (request.method === "GET")
      return Response.json({ payload: snapshot(version, version ? 10 : null) });
    const change = (await request.json()) as { expectedVersion: number; value: number };
    if (version === 0) {
      expect(change).toEqual({ expectedVersion: 0, value: 1 });
      version = 1;
      return Response.json({ message: "Version changed" }, { status: 409 });
    }
    expect(change).toEqual({ expectedVersion: 1, value: 11 });
    return Response.json({ payload: snapshot(2, 11) });
  });
  let attempts = 0;
  const result = await objects().transaction("views", (current) => {
    attempts++;
    return { value: (current.value ?? 0) + 1 };
  });
  expect(result.value).toBe(11);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(calls).toEqual(["GET", "PUT", "GET", "PUT"]);
  expect(attempts).toBe(2);
});

test("only write conflicts are retried and maxAttempts bounds a transaction", async () => {
  let status = 409;
  let writes = 0;
  spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (request.method === "GET") return Response.json({ payload: snapshot(3, 10) });
    writes++;
    expect(request.method).toBe("DELETE");
    expect(new URL(request.url).searchParams.get("expectedVersion")).toBe("3");
    return Response.json({ message: "Cannot write" }, { status });
  });
  await expect(
    objects().transaction("views", () => ({ delete: true }), { maxAttempts: 2 }),
  ).rejects.toBeInstanceOf(ServerStorageError);
  expect(writes).toBe(2);
  status = 403;
  await expect(objects().transaction("views", () => ({ delete: true }))).rejects.toBeInstanceOf(
    ServerStorageError,
  );
  expect(writes).toBe(3);
  await expect(
    objects().transaction("views", () => {
      throw new Error("cancel");
    }),
  ).rejects.toThrow("cancel");
  expect(writes).toBe(3);
});

test("explicit writes send stable operation IDs on PUT and DELETE", async () => {
  const headers: Array<string | null> = [];
  spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    headers.push(new Headers(init?.headers).get("idempotency-key"));
    return Response.json({ payload: snapshot(1, 1) });
  });
  const state = objects();
  await state.put("views", 1, 0, { idempotencyKey: "operation-1" });
  await state.delete("views", 1, { idempotencyKey: "operation-2" });
  await expect(state.put("views", 1, 0, { idempotencyKey: "bad key" })).rejects.toThrow(
    "Invalid Idempotency-Key",
  );
  expect(headers).toEqual(["operation-1", "operation-2"]);
});
