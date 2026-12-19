# Adopting a schema of another migrator

A project moves the ownership of an existing schema, built by another migrator, SQL scripts, and manual changes, to `kern-migrations`: the first migration builds the schema as it is, and every later change is a migration of the history.
A new target, such as a database of development, tests, or CI, runs the first migration.
On an installation that the previous migrator built, the same migration recognizes the schema, checks that it has the structure that the migration builds, and changes nothing, so that a project of many installations moves them all by an ordinary `migrate`, without a step for each.

[Moving from rake-db](moving-from-rake-db.md) tells how to recognize and check a schema of rake-db, [checking a database for drift](checking-a-database-for-drift.md) checks the target while other code still changes its schema, and [writing and checking a baseline](writing-and-checking-a-baseline.md) shares the question of writing a migration from a schema.

## Example

- A production database of PostgreSQL 19 of about 215 GB, with only the schema `public`, built over 15 years by Django South migrations, by SQL files applied outside South, such as PL/pgSQL functions and triggers that maintain tables of counters, and by manual changes.
- `south_migrationhistory`, the table of versions of South, lists the applied South migrations, but its completeness proves nothing of the structure, because SQL scripts and manual changes also shaped the schema.
- South is frozen, while Django keeps running against the schema for months as an admin, its models edited by hand to follow the schema.
- New databases build the schema by running the first migration, instead of `pg_dump --schema-only` of production.
- The application connects as a role that owns the objects; another login role is a member of it and sets `role` to it.

## Adopting the schema in the first migration

Preliminary decisions:

- A helper of the first migration takes its steps and a check that recognizes a schema of the previous migrator, such as `adoptOrCreate({ when, ignoreTables, create })`:
  - When the check does not recognize the target, the migration runs its steps, as any migration.
  - When it does and the target has the structure that the steps build, the migration changes nothing, and `migrate` records its key and applies the later migrations.
  - When it does and the structures differ, the migration fails with the lines of the difference, and the target stays unchanged.
- The check belongs to the project, such as that the table of versions of the previous migrator exists; the migrator knows nothing of the previous one.
- An adopted target is in the same state as one that the first migration built, so `rollback` and `redo` treat both alike, and `down` drops the tables that the previous migrator built.
- The first migration keeps the table of versions of the previous migrator: an earlier release of the application, deployed again, would take its absence for an empty database.
  A later migration drops it with `IF EXISTS`, since a new target lacks it.

Open questions:

- Decide the names of the helper and of its options, and whether it is a step or an option of the migration.
- Decide how an operator checks an installation before the release, so that a difference does not fail its deployment, such as by a command that only reads.
- Decide whether the helper takes known differences, such as those of one installation that a later migration removes.
- Decide what the helper does in a migration that runs outside a transaction, whose steps the comparison cannot roll back.
- Decide how a migration test covers the adoption, since `verifyMigrations` runs the migration on an empty schema, where the check recognizes nothing.

## Checking the structure

The versions of the previous migrator do not describe the changes made outside it, so the migration compares structures.

Preliminary decisions:

- The migration runs its steps in a temporary schema of the target database, as `verifyMigrations` does, compares the description of that schema with the description of the target schema, and rolls the temporary schema back.
  - The migration itself is the expected structure, so nothing saved beside it can go stale.
  - One server describes both schemas, so the comparison does not depend on the version of PostgreSQL, whose major versions may format definitions differently, such as of views.
- The comparison includes the order of columns, owners, and privileges, and leaves out the tables of `ignoreTables`, such as `south_migrationhistory`, and the table of versions of `kern-migrations`.

Open questions:

- Definitions must not name the two schemas.
  With the described schema in the search path, `pg_get_indexdef` and `pg_get_triggerdef` leave its name out in their pretty form, as for the 398 indexes and 9 triggers of the example, and so do the definitions of constraints and views.
  Decide how to leave it out of the definitions of functions and statistics, which name it always, without touching the bodies of functions, and check the definitions of rules.
- A step that names the target schema, such as `public.post` left from a dump, reaches the objects of production rather than those of the temporary schema.
  Decide how the helper rejects such a step before it changes or locks them.
- The temporary schema has neither the owner nor the privileges of the target schema; decide whether the comparison leaves out those of the schema itself.
- The steps hold a lock for each object that they create until the transaction ends, in the shared lock table of the server.
  The example has about 630 relations and builds in less than a second, while the default settings give 6400 slots; decide whether the guide names the limit.
- An extension that the first migration creates exists on the target; check `createExtension` in the temporary schema.
- Decide whether the comparison bounds its wait for the locks of the target with `lock_timeout`, since `pg_get_viewdef` takes `AccessShareLock` on the relations of a view until the transaction ends.
- The description leaves out comments and tablespaces; decide whether the comparison needs them.

## Writing the first migration

A schema built without a history to squash has only its dump, so the open question of a baseline, whether anything writes SQL from a schema, becomes concrete here.

- `pg_dump --schema-only` qualifies every object with its schema, also in text such as `nextval('public.post_id_seq'::regclass)`, emits `OWNER TO` and grants unless `--no-owner` and `--no-privileges`, starts with settings, such as an empty `search_path` and `check_function_bodies` turned off, emits the psql meta-commands `\restrict` and `\unrestrict` in its recent versions, and orders the objects its own way.
- Decide whether `kern-migrations` offers a command that turns a dump into a migration that relies on the search path, or the documentation gives a recipe: dump with `--no-owner` and `--no-privileges`, exclude the objects of the previous migrator, such as with `--exclude-table`, which keeps the sequence of a `serial` column of an excluded table unless its pattern matches the sequence too, remove the settings and meta-commands, remove the qualification of the target schema, which the [comparison in a temporary schema](#checking-the-structure) requires, and check the result against production.
  A command must tell a qualified name from text that only looks like one, such as in the body of a function, and the migrator [leaves generating migrations to the application](../contributing/decisions/migrations/migrator-scope.md).
- `--no-privileges` also drops the privileges of the schema, such as `REVOKE USAGE ON SCHEMA public FROM PUBLIC` of a production database, which the comparison then reports on the line of the schema.
  Decide whether the first migration sets the privileges of the schema, or the comparison lists them as known differences.
- The comparison does not catch every qualification that the recipe leaves.
  A function body given as a string, such as the body of a PL/pgSQL trigger function, keeps its original text.
  So a body that names `public.counter` matches production and fails, or changes another table, only when it runs, such as in a trigger that maintains a table of counters.
  Decide how the guide tells to check the functions and triggers on a new database, such as by tests that run them.
- PostgreSQL checks a body of a SQL function given as a string, such as `AS $$SELECT ... FROM post$$`, when it creates the function, unless `check_function_bodies` is off, which `SET LOCAL` keeps off for the later migrations in the transaction of the call; a body of `RETURN` or `BEGIN ATOMIC` records its dependencies and needs its tables first whatever the setting.
  Decide whether the recipe orders functions after tables or restores the setting.
- Decide what `down` of the first migration is: `verifyMigrations` requires it to restore the empty structure, which takes the drops of hundreds of objects in reverse order, while [irreversible migrations in verification](irreversible-migrations-in-verification.md) would let it have none.
- `verifyMigrations` checks the first migration as any migration, and the comparison checks it against production; neither checks rows that a new database needs, such as reference data.

## Guide

A page of the documentation on adopting a schema, with the example from end to end:

- Freeze the previous migrator, and [check for drift](checking-a-database-for-drift.md) while other code still runs against the schema, such as Django as an admin.
- Write the first migration from a dump, verify the history with `verifyMigrations`, and compare the structure it builds with production.
- Bring every installation to the last version of the previous migrator, since the first migration fails on an earlier one.
- In the first release, `migrate` adopts the schema of every existing installation, and builds it on a new target instead of restoring a dump.
- The first migration names no roles, so its objects belong to the role that runs it; a login role that is a member of the owner sets `role` to the owner before migrating, such as by `ALTER ROLE ... SET role` or by the options of its connection, so that the objects of later migrations belong to the owner too.
  Decide whether grants to other roles and default privileges, which differ between environments, belong in a setup of each environment or in migrations that name roles that every environment creates.
- The objects of the previous migrator stay on production until a later migration drops them, which needs `IF EXISTS`, since a new target lacks them.

## Other projects

- Drizzle ORM, has: `drizzle-kit pull --init` writes a migration of the database and records it as applied without running it, only on a database without applied migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L995-L1028), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L211-L219)).
- Prisma ORM, has: its baselining workflow writes the SQL of the first migration from the models with `migrate diff --from-empty --to-schema` and records it as applied with `migrate resolve --applied`, without comparing the database with that migration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/baselining.mdx#L56-L69)).
- Django, has: `migrate --fake-initial` records an initial migration without running it when the tables of the models of its `CreateModel` operations exist, and for its `AddField` operations the column or, for a many-to-many field, the intermediary table; it compares names only, and skips the models that the database does not migrate, such as unmanaged ones ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L310-L413), [docs](https://github.com/django/django/blob/6.0.10/docs/ref/django-admin.txt#L805-L814)).
- rake-db, has: `pull` writes a migration of the database and records it as applied ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34)).
- node-pg-migrate, has: `fake` records migrations without running them ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L116-L119)).
- Alembic, has: `stamp` records a revision in the table of versions without running migrations ([source](https://github.com/sqlalchemy/alembic/blob/rel_1_20_1/alembic/command.py#L729-L793)).
- Kysely, same: its `Migrator` records a migration after running its `up` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L154-L241)).
