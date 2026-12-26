# @usex/sync-store-collab

Collaborative JSON documents for offline-capable Sync Store clients. Each edit is an immutable Automerge change. A second device can edit another field while disconnected and both changes converge on reconnect.

```ts
import { CollaborativeDocument } from "@usex/sync-store-collab";

const note = new CollaborativeDocument<{ title: string; summary: string }>(
  storage, "meeting", error => console.error("Document error", error)
);
const unsubscribe = note.subscribe(value => render(value));
render(note.value);
await note.change(draft => { draft.title = "Planning"; });
unsubscribe();
note.close();
```

Open a store with the same server-authorized user, project and branch on participating devices. Authorize the `collab/<document-id>/` prefix only for members. The package does not grant other users access. Use an isolated, persistent cache and disable TTL for these keys. A fresh replica needs the complete change history. Do not remove individual change records or apply eviction to this prefix. A single binary change is limited to 64 KiB before base64 encoding and consumes one storage key. Subscription callbacks receive the merged document. Concurrent replacements of the same scalar follow Automerge conflict semantics. For concurrent text editing use Automerge text operations within the change callback.


A document acquires a shared wildcard subscription because each new edit creates a previously unknown key. Socket clients receive live events. HTTP and encrypted HTTP clients discover peer edits on the SDK's five-second polling interval while online. Closing the document releases its subscription; another document or an application subscription on the same store continues to receive updates. Limit the credential's read prefixes to the documents its holder may access.

`change()` resolves after acceptance into the local outbox when offline. An online delivery failure can reject after local persistence. Read `storage.getStatus().pendingCount` or await `storage.flush()` after connectivity returns to check delivery.
