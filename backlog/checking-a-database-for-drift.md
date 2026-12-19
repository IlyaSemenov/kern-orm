# Checking a database for drift

Checking that a database has the structure that its applied migrations build, and reporting the objects that no migration built, such as an index added by hand, and those that differ from what the migrations built, such as a column that another application changed.
`migrate diff` of Prisma ORM compares a database with a directory of migrations, which must then hold only the applied ones, and reports a difference by its exit code with `--exit-code` ([docs](https://www.prisma.io/docs/cli/v7/migrate/diff)).

A project that [adopts a schema of another migrator](adopting-a-schema-of-another-migrator.md) runs the check against production from CI or by an operator while other code still runs against the schema, such as Django as an admin in the example of that item.

`findTableMismatches` of kern-orm checks only the tables of a `Db`, and `verifyMigrations` already compares the structures of a schema before and after a rollback.

Preliminary decisions:

- It compares the description of the target with the description of the structure that the applied keys of the history build on a database that the project gives, so that a pending migration is no drift.
  On the target, it reads the catalogs and the rows of the table of versions of the history, and needs a role that may read that table and changes nothing.
- It is a command of the command line, which prints the lines of the difference and exits with a code other than 0 when the structures differ.

Open questions:

- Decide how the command line takes the database of the expected structure, since its target is the checked database, such as an option of `runMigrationCli`.
- The check may report drift when `migrate` commits between reading the applied keys and describing the target.
  Reading the keys again after the description misses a [change outside a transaction](../contributing/architecture/migrations.md#changes-outside-a-transaction), such as `CREATE INDEX CONCURRENTLY`, that has finished while its key is not recorded yet.
  Decide whether the check takes the lock of the target, which it must poll as `migrate` in a session does rather than wait for in a transaction, since the index build waits for the snapshot of a waiting transaction, or rules out this window otherwise.
- Decide what it does with an applied key that the history lacks.
- The role of the check owns no objects, so the comparison needs the expected owner of the objects of the target apart from the role that describes them, as the [comparison of structures](adopting-a-schema-of-another-migrator.md#checking-the-structure) asks.
- Other histories of the target, such as of a package, build objects that one history does not; decide whether the check compares the target with all of its histories, or leaves out the objects of the others, and how it leaves out the tables of versions.
- It needs the exclusions and known differences of the comparison, such as for the objects of the previous migrator.

## Other projects

- Prisma ORM, has: `migrate dev` applies the history to a shadow database and compares its structure with the development database, and `migrate deploy` does not ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48)).
- Drizzle ORM, same: `drizzle-kit check` compares the tables with the snapshots of the migrations, not with a database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/check-postgres.ts#L11-L30)).
- Kysely, same: its `Migrator` checks the names of the migrations, not the structure of the database ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- rake-db, same: `db g` compares the database with the tables of Orchid ORM, not with the structure that the migrations build ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/generate-migrations.md)).
- node-pg-migrate, same: the runner checks the names of the migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).
