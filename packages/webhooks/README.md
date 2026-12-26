# Signed webhooks

Configure `SYNC_WEBHOOK_TARGETS` on all API replicas as a JSON array of operator-managed destinations. Each entry has tenant (null for default), project, a unique name per project, HTTPS url and a separate random secret of at least 32 characters. Restart after changes. Restrict destinations to trusted receivers. Every sync change queues metadata (id, key, action) in its database transaction.

Use `verifyWebhook(secret, timestamp, rawBody, signature)` from `@usex/sync-store-webhooks` before parsing JSON. Read x-sync-timestamp and x-sync-signature. Reject stale timestamps and deduplicate by event ID. A 2xx response acknowledges delivery. Errors retry with exponential delay up to five attempts. History expires after seven days.

Services → Webhooks uses the destination name as namespace. Grant POST and `webhooks:read` for `webhooks-history` or `webhooks:write` for `webhooks-retry`. Supply the failed delivery’s _id as id.
