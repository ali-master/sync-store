# KV schema registry

In Services → Schema, enter a KV namespace and publish the example with expectedVersion 0. Use the current version for subsequent changes. The registry retains 20 revisions. Publish an earlier definition as a new version to roll back. New KV puts must satisfy the active definition. Existing rows remain readable.

The supported JSON Schema subset accepts object, properties with primitive, object or array type declarations, required and additionalProperties. Up to 64 fields are supported. Patterns, references and arbitrary expressions are excluded. Use `schemaRegistry({serverUrl,apiKey,namespace})` from `@usex/sync-store-schema`. Grant POST and `schema:read` for `schema-history` and `schema-validate`, or `schema:write` for `schema-publish`. Validate rejects invalid candidates with HTTP 400.
