---
"kern-migrations": minor
---

Reject unknown options of migration helpers, such as `uniqe` instead of `unique` in `createIndex`.
If a released migration fails to load, keep the SQL that it ran: remove the misspelled option rather than correct it, and change the schema in a new migration.
