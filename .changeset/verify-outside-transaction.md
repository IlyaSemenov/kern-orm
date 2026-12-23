---
"kern-migrations": minor
---

Add the `outsideTransaction` option to `verifyMigrations`, which also verifies the changes that steps make outside a transaction, such as `createIndex` with `concurrently`.
