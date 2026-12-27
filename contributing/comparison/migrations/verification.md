# Verification and tests of migrations

## Verifying a history

Verification applies each migration that can be undone, rolls it back and requires the structure that the migration found, and applies it again.

- rake-db-testing, lacks: it checks only the applied versions after each step, so it misses a `down` that leaves a change that `up` makes again without an error, such as `SET NOT NULL` ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L53)).
- node-pg-migrate, lacks: `redo` rolls back the last migration and applies it again without checking the structure ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).
- Prisma ORM, lacks: its migrations have no rollback, and `migrate dev` runs them in a shadow database and compares its structure with the development database, to find changes made outside the migrations ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L29-L36)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)), and `drizzle-kit check` compares the schema with the snapshots of the migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/check-postgres.ts#L11-L30)).
- Kysely, lacks: its `Migrator` applies and rolls back migrations without checking the structure ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).

## Verifying irreversible migrations

`verifyMigrations` applies a migration that has a step with `irreversible: true` without rolling it back, and verifies the other migrations as usual.

- Prisma ORM, differs: `migrate dev` applies the history to a shadow database without rolling it back ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48)).
- rake-db-testing, lacks: its verification runs `down` and `up` of each migration, and has no mode without them ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69)).
- Drizzle ORM, lacks: it has no verification of migrations, which have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, lacks: its `Migrator` has no verification of migrations ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, lacks: it has no verification of migrations, and `redo` runs `down` and `up` of the last migration ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).

## Verification without lasting changes

`verifyMigrations` without `outsideTransaction` applies the migrations to a schema of its own and rolls back all its changes, also in a test transaction.

- rake-db-testing, same: it applies the history to a temporary schema in a transaction that it rolls back ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69)).
- Kysely, differs: a `Migrator` given a transaction applies the migrations in it, which the caller can roll back ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L502-L580)).
- Drizzle ORM, differs: `migrate` given a transaction applies the migrations in a savepoint of it, which the caller can roll back ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg.ts#L11-L20)).
- Prisma ORM, differs: `migrate dev` applies the history to a shadow database, which it creates again for each run ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48)).
- node-pg-migrate, lacks: the runner applies the migrations to the database of its connection, on which it begins and commits its transactions ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L492-L507)).

## Verifying changes outside a transaction

`verifyMigrations` with `outsideTransaction` also runs the changes that a step makes outside a transaction, twice in a row, and compares the structure that they give with that of `up` and `down`.

- Prisma ORM, differs: `migrate dev` applies the history to a shadow database as `migrate deploy` applies it, without a transaction of its own ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L698-L710), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161)).
- rake-db-testing, lacks: its verification runs in a transaction ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69)), as rake-db runs every migration.
- Drizzle ORM, lacks: it has no verification of migrations, and `migrate` runs them in a transaction ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L207-L228)).
- Kysely, lacks: its `Migrator` has no verification of migrations ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, lacks: it has no verification of migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).

## Tables in migration tests

The callbacks of a migration test take the database of the migration, so their SQL names tables without a schema.

- rake-db-testing, differs: its scenarios name tables with `schemaRef` ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/migration-scenario.ts#L17)).

## Tests of data changes

A migration test inserts rows before its migration applies, and checks them after it applies and after it rolls back.

- rake-db-testing, same: a scenario inserts rows in `setup` and checks them in `assertUp` and `assertDown` ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/migration-scenario.ts#L17-L40)).
- Kysely, differs: `migrateTo` applies the migrations up to the one before a migration, so a test of the application can insert rows, apply the migration, and check them ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L154-L241)).
- node-pg-migrate, differs: `count` stops a run before a migration, so a test of the application can insert rows, apply the migration, and check them ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L358-L365)).
- Drizzle ORM, lacks: `migrate` applies every pending migration, so a test can insert rows only before the first pending one ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Prisma ORM, lacks: `migrate deploy` applies every pending migration, so a test can insert rows only before the first pending one ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).

## Tests of migrations that fail

A migration test with `assertUpError` inserts rows that its migration rejects, and checks the error.

- rake-db-testing, same: a scenario with `assertUpError` checks the error of applying its migration ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/migration-scenario.ts#L34-L40)).
- Kysely, differs: `migrateTo` applies the migrations up to the one before a migration, so a test of the application can insert rows and check the error of applying the migration ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L154-L241)).
- node-pg-migrate, differs: `count` stops a run before a migration, so a test of the application can insert rows and check the error of applying the migration ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L358-L365)).
- Drizzle ORM, lacks: `migrate` applies every pending migration, so a test can insert rows only before the first pending one ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Prisma ORM, lacks: `migrate deploy` applies every pending migration, so a test can insert rows only before the first pending one ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
