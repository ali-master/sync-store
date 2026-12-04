import { expect, test } from "bun:test";
import { CollaborativeDocument } from "../src";

function replica() {
  const values = new Map<string, string>();
  const listeners = new Map<string, Set<(event: any) => void>>();
  const store = {
    retainSubscription: () => () => {},
    getAllKeys: () => [...values.keys()],
    getItem: (key: string) => values.get(key),
    async setItem(key: string, value: string) {
      values.set(key, value);
      for (const listener of listeners.get("change") ?? []) listener({ key, newValue: value });
    },
    on(type: string, listener: (event: any) => void) {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set);
      set.add(listener);
      return () => set.delete(listener);
    },
  };
  return {
    values,
    store,
    open: (id = "meeting") =>
      new CollaborativeDocument<{
        title: string;
        notes: string;
      }>(store as any, id, (error) => {
        throw error;
      }),
  };
}

test("offline edits converge after reordered and duplicate delivery, including on reopen", async () => {
  const left = replica(),
    right = replica();
  const a = left.open(),
    b = right.open();
  await a.change((draft) => {
    draft.title = "Monday";
  });
  await a.change((draft) => {
    draft.title = "Tuesday";
  });
  await b.change((draft) => {
    draft.notes = "Lunch";
  });
  const aChanges = [...left.values].reverse();
  for (const [k, v] of right.values) await left.store.setItem(k, v);
  for (const [k, v] of [...aChanges, ...aChanges]) await right.store.setItem(k, v);
  expect(a.value).toEqual({ title: "Tuesday", notes: "Lunch" });
  expect(b.value).toEqual(a.value);
  b.close();
  expect(right.open().value).toEqual(a.value);
  expect(right.open("unrelated").value).toEqual({});
});

test("changes from one handle serialize, rejected writes leave it editable", async () => {
  const local = replica(),
    doc = local.open();
  const save = local.store.setItem;
  local.store.setItem = async () => {
    throw new Error("quota");
  };
  await expect(
    doc.change((d) => {
      d.notes = "lost";
    }),
  ).rejects.toThrow("quota");
  expect(doc.value).toEqual({});
  local.store.setItem = save;
  await Promise.all([
    doc.change((d) => {
      d.notes = "a";
    }),
    doc.change((d) => {
      d.notes += "b";
    }),
  ]);
  expect(doc.value.notes).toBe("ab");
  doc.close();
  await expect(
    doc.change((d) => {
      d.title = "x";
    }),
  ).rejects.toThrow("closed");
});

test("an uncertain write and its successor can arrive in either order without reusing an actor sequence", async () => {
  const local = replica(),
    remote = replica(),
    localDoc = local.open(),
    remoteDoc = remote.open();
  const save = local.store.setItem;
  const uncertain = new Map<string, string>();
  local.store.setItem = async (key, value) => {
    uncertain.set(key, value);
    throw new Error("local cache quota after outbox persistence");
  };
  await expect(
    localDoc.change((d) => {
      d.title = "queued";
    }),
  ).rejects.toThrow("quota");
  local.store.setItem = save;
  await localDoc.change((d) => {
    d.notes = "next";
  });
  for (const [key, value] of [...local.values, ...uncertain])
    await remote.store.setItem(key, value);
  for (const [key, value] of uncertain) await local.store.setItem(key, value);
  expect(remoteDoc.value).toEqual({ title: "queued", notes: "next" });
  expect(localDoc.value).toEqual(remoteDoc.value);
  localDoc.close();
  remoteDoc.close();
});
