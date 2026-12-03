# Dry runs of migrations

Printing the SQL that the pending migrations would run without running it.

For each pending step, a dry run would print the SQL text that the run selects, or name the migration and the step when the selected operation is a function, without calling it: `createIndex` with `concurrently` selects SQL text inside a transaction and, outside one, a function that checks the catalog before it builds the index.

## Other projects

- node-pg-migrate, has: `dryRun` logs the SQL of the operations without running it, but creates the table of the history, and the queries of `pgm.db` still run ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L464), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L339-L390)).
- Prisma ORM, differs: `migrate diff --script` prints the SQL of the difference between two states, such as a database and its migrations, rather than the SQL of the pending migrations ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-diff)).
- Drizzle ORM, same: `migrate` runs the SQL of the pending migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, same: its `Migrator` runs the functions of the migrations ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts)).
- rake-db, same: its commands have no mode that prints SQL without running it ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md)).
