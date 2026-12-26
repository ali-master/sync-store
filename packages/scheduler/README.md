# Recurring jobs

Use `scheduler({serverUrl,apiKey,namespace:"reports"}).save("daily","0 9 * * *","Asia/Dubai")` from `@usex/sync-store-scheduler`. A five-field cron expression enqueues a message with schedule and scheduledAt in the namespace queue. Workers consume through the queue SDK. Missed intervals coalesce into one delivery on restart. Dispatch, history and schedule advancement commit together. History lasts 30 days.

In Services → Scheduler, use the queue name as namespace. `scheduler-save` and `scheduler-remove` require POST and `scheduler:write`, which authorizes recurring delivery to that queue. `scheduler-list` and `scheduler-history` require POST and `scheduler:read`. Cancellation affects future deliveries.
