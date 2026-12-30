---
"kern-orm": minor
---

Add `onConflict(...columns).doSelect()` after `insert` and `insertMany` to return the existing record unchanged when a record with the same key exists.
On PostgreSQL versions older than 19, it requires `postgresVersion` in `createDatabase()` and supports only `insert`.
