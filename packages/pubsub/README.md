# Channel subscriptions

Use `@usex/sync-store-pubsub` with POST permission. Grant `pubsub:write` to producers and `pubsub:read` to subscribers. Each namespace is one channel. Browser sessions need an explicit namespace list on the parent key. Pass a cached, renewable session provider instead of the server key in browsers.

```ts
import {PubSub} from "@usex/sync-store-pubsub";
const bus=new PubSub({serverUrl,apiKey});
const stop=bus.subscribe("orders",console.log,console.error);
await bus.publish("orders",{id:42});
```

Call `stop()` to unsubscribe. Reads poll each second and catch up in ordered pages of 32. Pass a saved sequence as the fourth argument to resume. Consumers should tolerate duplicates. Each event holds up to 16 KiB and expires after one hour. In Services → Pubsub, publish a JSON value or read after a sequence. MCP equivalents are `pubsub-publish` and `pubsub-read`.
