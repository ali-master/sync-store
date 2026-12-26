# Feature flags

Use `featureFlags({serverUrl,session,namespace:"web"}).enabled("new-search")` from `@usex/flags`. Browser sessions need POST and an explicit `flags:read` grant for web. Evaluation uses the signed-in user and returns a boolean. Backends can pass a user ID as a second argument. Keep authorization checks independent of flags.

Use Services → Flags or `flags-save` to choose a percentage and an early-access group of user IDs. Enabled flags include that group plus the deterministic percentage. Disabled or missing flags return false. `flags-evaluate` needs read permission. `flags-save`, `flags-list` and `flags-remove` require a server key with `flags:write` for the namespace.
