# Private object storage

Configure a private S3 bucket using SYNC_STORAGE_BUCKET, AWS_REGION and a server IAM role, or set SYNC_STORAGE_ENDPOINT to a trusted MinIO endpoint. Restrict credentials to the bucket, enable server-side encryption and expire abandoned multipart uploads. Configure browser CORS to expose ETag. Object names are one segment. Each namespace is shared by its permitted users.

```ts
import {objectStorage} from "@usex/sync-store-storage";
const files=objectStorage({serverUrl,session,namespace:"reports"});
const {url}=await files.upload("report.pdf");
const response=await fetch(url,{method:"PUT",body:file});
if(!response.ok) throw Error("Upload failed");
```

Signed URLs expire after five minutes. Treat them as bearer secrets. Services → Storage and MCP expose `storage-list` and `storage-download` with `storage:read`. Grant `storage:write` for `storage-upload`, `storage-remove`, `storage-begin`, `storage-part`, `storage-complete` and `storage-abort`. Use POST permission and explicit namespace grants for delegated clients. For multipart transfers begin, sign each numbered part, PUT each chunk, and complete with sorted number/etag pairs. Abort failed transfers.
