# Adopting a schema of another migrator

[`adoptOrCreate`](../docs/migrations/adopting.md) adopts a schema that another migrator, SQL scripts, and manual changes built.
The remaining tasks are to write the first migration from a large existing schema, and to cover the gaps in the check of the structure.

[Checking a database for drift](checking-a-database-for-drift.md) checks the target while other code still changes its schema, and [writing and checking a baseline](writing-and-checking-a-baseline.md) shares the question of writing a migration from a schema.

## Example

- A production database of PostgreSQL 19 of about 215 GB, with only the schema `public`, built over 15 years by Django South migrations, by SQL files applied outside South, such as PL/pgSQL functions and triggers that maintain tables of counters, and by manual changes.
- `south_migrationhistory`, the table of versions of South, lists the applied South migrations, but its completeness proves nothing of the structure, because SQL scripts and manual changes also shaped the schema.
- South is frozen, while Django keeps running against the schema for months as an admin, its models edited by hand to follow the schema.
- New databases build the schema by running the first migration, instead of `pg_dump --schema-only` of production.
- The application connects as a role that owns the objects; another login role is a member of it and sets `role` to it.

## Writing the first migration

- `pg_dump --schema-only` qualifies every object with its schema, also in text such as `nextval('public.post_id_seq'::regclass)`, emits `OWNER TO` and grants unless `--no-owner` and `--no-privileges`, starts with settings, such as an empty `search_path` and `check_function_bodies` turned off, emits the psql meta-commands `\restrict` and `\unrestrict` in its recent versions, and orders the objects its own way.
- Decide whether `kern-migrations` offers a command that turns a dump into a migration that relies on the search path, or the documentation gives a recipe: dump with `--no-owner` and `--no-privileges`, exclude the objects of the previous migrator, such as with `--exclude-table`, which keeps the sequence of a `serial` column of an excluded table unless its pattern matches the sequence too, remove the settings and meta-commands, remove the qualification of the target schema, which the [comparison in a temporary schema](../contributing/architecture/migrations/adopting.md) requires, and check the result against production.
  A command must tell a qualified name from text that only looks like one, such as in the body of a function, and the migrator [leaves generating migrations to the application](../contributing/decisions/migrations/migrator-scope.md).
- `--no-privileges` also drops the privileges of the schema, such as `REVOKE USAGE ON SCHEMA public FROM PUBLIC` of a production database, which the comparison leaves out.
  Decide whether the first migration sets them.
- The comparison does not catch every qualification that the recipe leaves.
  A function body given as a string, such as the body of a PL/pgSQL trigger function, keeps its original text.
  So a body that names `public.counter` matches production and fails, or changes another table, only when it runs, such as in a trigger that maintains a table of counters.
  Decide how the guide tells to check the functions and triggers on a new database, such as by tests that run them.
- PostgreSQL checks a body of a SQL function given as a string, such as `AS $$SELECT ... FROM post$$`, when it creates the function, unless `check_function_bodies` is off, which `SET LOCAL` keeps off for the later migrations in the transaction of the call; a body of `RETURN` or `BEGIN ATOMIC` records its dependencies and needs its tables first whatever the setting.
  Decide whether the recipe orders functions after tables or restores the setting.
- Decide what `down` of the first migration is: `verifyMigrations` requires it to restore the empty structure, which takes the drops of hundreds of objects in reverse order, unless the migration [has none](../docs/migrations/testing.md#migrations-that-cannot-be-undone), which gives up its rollback.
- `verifyMigrations` checks the first migration as any migration, and the comparison checks it against production; neither checks rows that a new database needs, such as reference data.

## Checking the structure

Open questions:

- Decide how an operator checks an installation before the release, so that a difference does not fail its deployment, such as by a command that only reads, or by `migrate` with `count: 1` in a transaction that rolls back.
- Privileges that an installation gives to its own roles, such as to a read-only role by `ALTER DEFAULT PRIVILEGES`, differ from those of the migration.
  `acceptDifference` sees them only within the definitions of a changed object; decide whether a difference tells apart that only privileges or the owner differ.
- Steps that name the target schema, or in a target schema with extensions an object that they do not create, reach the target.
  The check rolls back what they change there, except `setval` and `nextval`, but not before they lock the objects; decide whether to reject such steps, such as by the locks that they took.
- The steps hold a lock for each object that they create until they roll back, in the shared lock table of the server.
  The example has about 630 relations, while the default settings give 6400 slots; decide whether the guide names the limit.
- Decide whether the check bounds its wait for the locks of the target with `lock_timeout`, since describing a view or a constraint takes `AccessShareLock` on its relations until the transaction of `migrate` ends.

## Guide

The [page of the documentation](../docs/migrations/adopting.md) tells how to write the first migration with helpers.
Extend it for a large schema:

- Write the first migration from a dump, as decided [above](#writing-the-first-migration).
- [Check for drift](checking-a-database-for-drift.md) while other code still runs against the schema, such as Django as an admin.
- A login role that is a member of the owner sets `role` to the owner before migrating, such as by `ALTER ROLE ... SET role` or by the options of its connection, so that the check accepts the owner and the objects of later migrations belong to it.
  Decide whether grants to other roles and default privileges, which differ between environments, belong in a setup of each environment or in migrations that name roles that every environment creates.

## Other projects

- Drizzle ORM, has: `drizzle-kit pull` writes a migration of the database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L995-L1028)).
- rake-db, has: `pull` writes a migration of the database ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34)).
