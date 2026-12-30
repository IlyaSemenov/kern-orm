---
"kern-migrations": minor
---

Add `new <name> --from-dump <file>` to `runMigrationCli()`, which creates a migration from the output of `pg_dump --schema-only`.
