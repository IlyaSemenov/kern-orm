---
"@kern-orm/orchid-interop": patch
---

Fix a memory leak on Node.js when `runInOrchidTransaction()` is called repeatedly without a database.
