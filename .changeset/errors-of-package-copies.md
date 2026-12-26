---
"kern-db": patch
"kern-orm": patch
"kern-migrations": patch
"@kern-orm/reorder": patch
---

Fix `instanceof` being false for errors of another copy of the package in the application, such as `NotFoundError` or `MigrationError`.
