# Writing and checking a baseline

Writing the [baseline](../contributing/architecture/migrations.md#histories) of a history, and checking that it builds what the migrations it replaces build: a target that the baseline built is never compared with one that the replaced migrations built, so a difference between them stays unnoticed until a later migration fails on one of them.

## Writing

- Preliminary decision: a command of the command line, such as `squash`, creates the module of the baseline with blank steps that fail to load until they are filled in, as `new` creates a migration, and gives the keys of `replaces`, the keys of the history.
  It changes no target and removes no module.
  `squashmigrations` of Django writes the squashed migration from the operations of the migrations that it replaces ([source](https://github.com/django/django/blob/6.0.10/django/core/management/commands/squashmigrations.py#L134-L200)), and `migration:rollup` of MikroORM from the bodies of their `up` and `down` ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/utils/AbstractMigrator.ts#L148-L248)).
- Decide whether the command writes the keys into a module that the project passes as `replaces`, as `new` writes the list module, or prints them for the options of `defineMigrations`.
- Decide what the command does for a history that has a baseline, whose module it must not overwrite.
- Decide whether anything writes the SQL of the baseline from a schema that the replaced migrations built.
  The same question arises in [writing the first migration](adopting-a-schema-of-another-migrator.md#writing-the-first-migration) of an adopted schema from its dump.

Other projects:

- Drizzle ORM, has: `drizzle-kit pull --init` writes a migration of a database and records it as applied ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L995-L1028)).
- Prisma ORM, has: `migrate diff` writes the SQL of a baseline, such as from an empty database to the models ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/squashing-migrations.mdx#L72-L116)).
- rake-db, has: `pull` writes a migration of a database ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34)).
- Kysely, same: a baseline is a migration of its provider ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, same: `create` writes a migration from a template ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts)).

## Checking

- Preliminary decision: `verifyMigrations` of a history that keeps the modules of all keys of `replaces` compares the baseline with them by an option, with no database of its own.
  Without the option, it does not run the replaced modules, as [documented](../docs/migrations/squashing.md#write-the-baseline), since a project may keep modules that no longer run.
  - Decide how it tells a `replaces` that starts at the first migration of the history, whose modules build from an empty schema, from a shortened one, such as by an option that asks for the comparison.
  - It describes the structure that the replaced migrations leave and the structure that the baseline builds, and requires them to be the same.
  - Both run in the temporary schema, the baseline after a nested level of the replaced migrations rolls back, since two descriptions compare only under one search path.
  - It verifies the migrations after the last replaced key once, on the schema of the baseline.
- Decide whether it also rolls back the last replaced migration on the schema of the baseline, which `rollback` does on a target that the baseline built while the history keeps the modules.
- The comparison includes the order of the columns of a table and of the attributes of a composite type, which `INSERT` without a list of columns and `SELECT *` depend on, as [`describeStructure`](../docs/migrations/structure.md) does.
  The comparison after a rollback leaves the order out.
- Decide whether it compares the extensions that each path creates, whose objects the structure leaves out.
- The structure describes no rows, such as the reference data that a replaced migration inserts, and no state of a sequence.
  Decide how a project checks them, such as by a migration test of the baseline whose assertion runs after the replaced migrations and after the baseline, so that one assertion checks both, and how the file of such a test is named, since a baseline has no key.
- A release that squashes a history changes nothing on an existing target, so its data needs no check of its own: the migration tests of the later migrations cover it.
- Once the project removes modules of the replaced migrations, nothing compares the baseline.
  Decide whether the verification takes them apart from the history, such as from an archive that the patterns of the history exclude; otherwise a project keeps them in the history for as long as it wants the check.
- After squashing again, the history keeps at most the migrations between the two states, which have no schema to start from.
  Decide whether the verification takes the previous baseline to start them from, and compares what they build with the new baseline.
- The documentation must list what the comparison covers rather than claim that the databases are equal.
  It does not cover the [changes outside a transaction](../contributing/architecture/migrations.md#changes-outside-a-transaction) of the replaced migrations, whose `up` it runs instead, or objects outside the schema, such as roles.
  Comparing two databases that the project gives would cover them, at the cost of a setup that `verifyMigrations` does not need.

Other projects:

- Prisma ORM, has: `migrate diff` compares the structures that two directories of migrations build in a shadow database, which its squashing workflow does not run ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-diff)).
- Drizzle ORM, same: `drizzle-kit check` compares snapshots, not the structures that migrations build ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L606-L631)).
- Kysely, same: its `Migrator` checks the names of the migrations ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- rake-db, same: `pull` writes a migration of the database without comparing it with the history ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#pull)).
- node-pg-migrate, same: the runner checks the names of the migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Documentation

A page on squashing with an example from end to end: a history with a migration that fills a column and one that inserts reference data, a baseline that keeps their outcome, a target with rows that the release leaves as it is, a new target that the baseline builds, and a later migration that applies to both.
