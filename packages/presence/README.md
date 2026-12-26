# Room presence

Grant `presence:read` and `presence:write` with POST permission. For browser sessions explicitly allow each room as a namespace. A member is identified by the delegated user or by the backend key ID. Everyone authorized for the room sees these IDs. One identity has one entry per room.

```ts
import {Presence} from "@usex/sync-store-presence";
const room = new Presence({serverUrl,session});
const leave = await room.join("document-42",{state:"editing",position:12},renderMembers,console.error);
await leave();
```

The SDK refreshes every 15 seconds. Missing members expire after 45 seconds. Services → Presence exposes the same actions as `presence-heartbeat`, `presence-list` and `presence-leave`. The namespace selects the room. A heartbeat accepts online, editing, typing or away and an optional cursor position.
