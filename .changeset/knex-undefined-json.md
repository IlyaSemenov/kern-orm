---
"@kern-orm/knex-interop": patch
---

Fix a `ConnectionError` on postgres.js when a binding serializes to `undefined` through `toJSON()` and should be sent as SQL `NULL`.
