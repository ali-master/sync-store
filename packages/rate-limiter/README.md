# Rate limits

Services → Rate Limiter and administrator MCP tools `rate-limiter-save`, `rate-limiter-list` and `rate-limiter-remove` manage one fixed window per dimension for the administrator’s current project. Namespace is ignored for project settings. Choose project, user, key, ip, namespace or tool. Rules propagate within a second. Only applicable identities count. Administrator REST access remains available for recovery. A rejection returns 429. Set trusted proxies correctly for IP attribution.

Nest Shield handles local IP bursts. MongoDB counters share the budget across API processes. Use `rateLimiter({serverUrl,apiKey,namespace:"reports"}).consume("customer-42",10,60)` from `@usex/sync-store-rate-limiter` for custom actions. Grant POST and `rate-limiter:write` for `rate-limiter-consume`. Enforce the returned allowed flag in your backend. Reset is Unix milliseconds.
