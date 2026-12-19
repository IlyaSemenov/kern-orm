# Changed applied migrations

Detecting an applied migration that has changed since it was applied.

What to compare is open: comparing the text of the module catches a change of that module, and comparing the SQL text of its steps catches a change of that SQL; a change inside an imported function, such as of the function outside a transaction of a helper, goes unnoticed when the module and the SQL text of its steps both stay the same.

## Other projects

- Prisma ORM, has: `migrate dev` rejects a migration whose checksum differs from that of its row ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/commands/src/commands/diagnose_migration_history.rs#L91-L104)), and `migrate deploy` warns about it ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/migration-histories.mdx#L50-L56)).
- Drizzle ORM, same: its table keeps a hash of each migration, which the migrator does not compare ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L21-L30)).
- Kysely, same: it compares the names and the order of the migrations, not their code ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- rake-db, same: it skips applied versions without comparing their modules ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L409-L485)).
- node-pg-migrate, same: its table keeps the names of the migrations and the times when they ran ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L261-L314)).
