import { SyncStore } from "../src/remote-storage";
import { Logger, LogLevel } from "../src/utils/logger";

Logger.setLevel(LogLevel.NONE);
const config = { namespace: "bench", userId: "local", autoConnect: false };
const source = new SyncStore(config);
const snapshot = source.dehydrate();
source.destroy();
snapshot.items = Array.from({ length: 500 }, (_, i) => ({
  key: `key-${i}`,
  value: { text: "a".repeat(256), id: i },
}));

function measure(label: string, run: () => void) {
  run();
  const times = Array.from({ length: 7 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(`${label}: ${times[3]!.toFixed(2)} ms median (7 runs)`);
}

measure("Hydrate 500 cached records", () => {
  const client = new SyncStore({ ...config, initialSnapshot: snapshot });
  if (client.length !== snapshot.items.length) throw new Error("Missing cached records");
  client.destroy();
});

const client = new SyncStore({ ...config, initialSnapshot: snapshot });
try {
  for (let i = 0; i < 1_000; i++) await client.setItem("draft", i);
  measure("Export 500 records 20 times with 1,000 pending writes", () => {
    for (let i = 0; i < 20; i++) {
      if (client.dehydrate().items.length !== snapshot.items.length)
        throw new Error("Unexpected snapshot contents");
    }
  });
} finally {
  client.destroy();
}
