# @usex/collab

Collaborative JSON documents for offline-capable Sync Store clients. Each edit is an immutable Automerge change. A second device can edit another field while disconnected and both changes converge on reconnect.

```ts
import { CollaborativeDocument } from "@usex/collab";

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
