# Capabilities the migrator does not add

`kern-migrations` applies, rolls back, and verifies histories of migrations of SQL text, and leaves other tasks to the application.

- Generating migrations from tables, as [`db g`](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/generate-migrations.md) of Orchid ORM does, and generating tables from the database, as [`db pull`](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#pull) does: tables of kern-orm state what the database guarantees rather than describe its DDL.
- Generating migrations by reading a database, as `pull` of [rake-db](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34) does, which needs no other program: `pg_dump` already writes the SQL of tables, functions, triggers, and other objects of a schema for each version of PostgreSQL, so `new --from-dump` converts its dump, and the project chooses with the options of `pg_dump` what the dump has.
  A script in the documentation to copy into the project would keep the command line smaller, but its copies would not get fixes, such as for a new format of the dump.
- Column types of migrations, as `createTable` and `changeTable` of rake-db take: migrations and helpers take SQL text, and the database names its constraints and indexes as the migration does.
- Commands that create, drop, or reset a database, or rename migrations, as `rebase` and `change-ids` of rake-db do, and callbacks before and after migrating: the application calls `migrate` and runs its own code around it.
- SQL files of definitions that migrating applies again, such as of functions, triggers, and views, as the [recurrent migrations](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#L299-L310) of rake-db, with which a developer changes a definition by editing its file rather than adding a migration.
  A file holds only the last definition, and the files apply after the migrations: a migration that uses a definition meets the version that its file applied before, or none on a new database or for a file new in the release.
  Rolling back does not restore the previous definition, and `verifyMigrations` applies and rolls back the steps of the history without the files.
  A migration changes a definition with `replaceFunction`, `replaceView`, or a SQL step instead.
- A command of the command line that verifies a history: migration tests need the assertions and the module resolution of the test runner, and a project adds such a command by handling its arguments before `runMigrationCli`.
