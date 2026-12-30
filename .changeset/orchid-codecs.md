---
"@kern-orm/orchid-interop": minor
---

Require the `codecs` option in `createOrchidInterop()`: pass `postgresJsCodecs()` of `@kern-orm/orchid-interop/codecs/postgres-js` if the application used `orchid-orm/postgres-js`, or `nodePostgresCodecs()` of `@kern-orm/orchid-interop/codecs/node-postgres` if it used `orchid-orm/node-postgres`.
With `nodePostgresCodecs()`, JSON text passed to a `json` or `jsonb` parameter in SQL text is no longer encoded twice.
