---
"kern-migrations": patch
---

Fix `verifyMigrations` rejecting a correct rollback of a migration that changes a setting such as `TimeZone`.
