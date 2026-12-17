# Running migrations

## Migrating from code

`migrate` applies the migrations from the code of the application, with its `Db` or `Database`.

- Drizzle ORM, same: `migrate(db, config)` applies the SQL migrations of a folder with a database of Drizzle ORM ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/migrator.ts#L7-L13)).
- Kysely, same: `migrateToLatest` of a `Migrator` applies the migrations of its provider ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts)).
- Prisma ORM, lacks: Prisma Client has no migrator, so an application runs `prisma migrate deploy` as a command ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- rake-db, same: `migrate(db, config)` applies the migrations of a configuration ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#programmatic-migrations)).
- node-pg-migrate, same: `runner(options)` applies migrations over a connection URL or a client of node-postgres ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).

## Migrating without an ORM

`migrate` takes a `Database` of kern-db or a driver, for an application that queries the database with another library.

- Drizzle ORM, differs: `drizzle-kit migrate` applies migrations from the command line, and the `migrate` function takes a database of Drizzle ORM ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, same: a `Migrator` runs on a `Kysely` instance, without declarations of tables ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts)).
- Prisma ORM, same: `prisma migrate deploy` applies the SQL files without Prisma Client ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- rake-db, same: it runs on an adapter of pqb, without the tables of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#programmatic-migrations)).
- node-pg-migrate, same: it runs over node-postgres ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).

## Command line

`runMigrationCli` gives a script of the application the commands `migrate`, `rollback`, `redo`, `status`, and `new`.

- Drizzle ORM, differs: `drizzle-kit generate` writes migrations and `drizzle-kit migrate` applies them, and no command rolls one back ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, lacks: its `Migrator` has no command line ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- kysely-ctl, same: its `migrate` commands, which follow those of knex, create, apply, and roll back the migrations of Kysely ([docs](https://github.com/kysely-org/kysely-ctl/blob/v0.22.0/README.md#migrate)).
- Prisma ORM, differs: `migrate dev` writes and applies migrations and `migrate deploy` applies them, and `migrate reset` applies the history again to an empty database instead of rolling back ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#prisma-migrate)).
- rake-db, same: `new`, `up`, and `down` create, apply, and roll back migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md)).
- node-pg-migrate, same: `create`, `up`, `down`, and `redo` create, apply, roll back, and redo migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts)).

## Callbacks before and after migrating

`migrate` has no callbacks before and after migrating: the application runs its own code around it, also in a transaction with it.

- rake-db, has: `beforeMigrate` and `afterMigrate` run around the migrations of a call, and `afterChangeCommit` after they commit ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L279-L301), [docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#before-and-after-callbacks)).
- Drizzle ORM, same: the configuration of `migrate` has no callbacks ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/migrator.ts#L7-L13)).
- Kysely, same: `MigratorProps` has no callbacks ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts)).
- Prisma ORM, same: its commands have no callbacks of the application ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- node-pg-migrate, same: the options of the runner have no callbacks ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).

## Migration status

`getMigrationStatus` and the command `status` list the applied, the pending, and the unknown migrations of a schema.

- Drizzle ORM, lacks: no command lists the pending migrations, and its table has a row for each applied one ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Kysely, same: `getMigrations` returns the migrations with the time when each was executed, if it was ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L70-L105)).
- Prisma ORM, same: `migrate status` compares the directory of migrations with `_prisma_migrations` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-status)).
- rake-db, same: `status` lists the applied and the pending migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#status-s)).
- node-pg-migrate, differs: no command lists the migrations, and a run with `dryRun` logs the names of the pending ones without running them ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L464-L490), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L376)).

## Applying a limited number of migrations

`migrate` and the command `migrate` take a count of the pending migrations to apply.

- Drizzle ORM, lacks: `migrate` applies every pending migration ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Kysely, differs: `migrateUp` applies one pending migration ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L245-L312)).
- Prisma ORM, lacks: `migrate deploy` applies every pending migration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- rake-db, same: the count of `up` and `count` of `migrate` limit the number of pending migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#up-or-migrate)).
- node-pg-migrate, same: `count` of the runner and the argument of `up` limit the number of pending migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L358-L365)).

## Migrating to a named migration

`migrate`, `rollback`, and `redo` take a count rather than the name of the last migration to keep applied.

- Kysely, has: `migrateTo(name)` applies or rolls back the migrations up to the named one ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L154-L241)).
- node-pg-migrate, differs: `file` applies or rolls back only the named file, and `timestamp` makes the count a time up to which the migrations apply ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).
- Drizzle ORM, same: `migrate` applies every pending migration and rolls none back ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Prisma ORM, same: `migrate deploy` applies every pending migration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- rake-db, same: `migrate` and `rollback` take a count ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L194-L218)).

## Rolling back migrations

`rollback` undoes the last applied migration, several of the last ones, or all of them.

- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, same: `migrateDown` undoes the last migration, and `migrateTo` undoes those after a named one, or all of them with `NO_MIGRATIONS`; a migration without `down` stays recorded as executed ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L154-L241)).
- Prisma ORM, lacks: its migrations have no rollback, and `migrate resolve --rolled-back` marks a failed migration as rolled back without changing the database ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx)).
- rake-db, same: `down` undoes the last migration, several of the last ones, or all of them ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#down-or-rollback)).
- node-pg-migrate, same: `down` undoes a count of migrations, or those after a time, by their `down` or by the reverses of their operations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Redoing a migration

`redo` undoes the last applied migration, or several of the last ones, and applies them again.

- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, differs: `migrateDown` and then `migrateUp` undo the last migration and apply it again ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L245-L312)).
- Prisma ORM, lacks: `migrate reset` drops the database or its schema and applies the whole history again ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-reset)).
- rake-db, same: `redo` undoes the last migration, or several of the last ones, and applies them again ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#redo)).
- node-pg-migrate, differs: `redo` runs `down` and then `up`, whose run can also apply other pending migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts)).
