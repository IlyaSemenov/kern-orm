# Adopting a schema in the first migration

A project may have many installations whose schema another migrator built, and new installations that only `kern-migrations` builds.
The first migration serves both: `adoptOrCreate` runs its steps on a new target, and adopts the schema of a target that the condition `adopt.when` of the project chooses.
To adopt a schema, it checks that the schema has the structure that the steps build.
To get that structure, it runs the steps in a temporary schema of the target database and rolls them back, so each installation moves by the ordinary `migrate` of its deployment.

`adopt.require`, which is optional, is a condition that an adopted schema must meet, such as that the previous migrator applied its last migration.
The check of the structure does not notice a skipped migration that changed only rows.

`adopt.up`, which is optional, changes an adopted schema before the check, such as by dropping the tables of the previous migrator, so nothing changes the schema after its structure is checked.

The check does not work for a role that may not create a schema in the database, and for steps that name the target schema, which would reach its objects instead of the temporary ones.
`adopt.checkStructure: false` adopts the schema without it.

## The check only on request

Without a check by default, more projects would adopt their schemas at the first attempt, but a difference would stay unnoticed until it breaks a later migration or a query of one installation.
A failed check rolls the adoption back, and its error tells what to do.

## Rejecting a schema in `adopt.when`

A function of `adopt.when` could throw for a schema that lacks the last migration of the previous migrator, so `adopt.require` would not be needed.
One query cannot name a table that may not exist, so each project would copy a function that looks for the table, then queries it, and throws an error of its own.
A query of `adopt.when` that returned `false` for such a schema would run the migration on it instead of rejecting it.

The option is not named `check`, which reads as the check of the structure that `adopt.checkStructure` controls.

## The name of the table of the previous migrator

An option such as `previousMigratorTable: "knex_migrations"` could recognize the schema, leave the table out of the comparison, and drop it with another option.
It is shorter than a query, but a migrator may have several tables, keep them in another schema, or have none, and each case would need an option of its own, as would checking that the last migrations of the previous migrator are applied.

## A helper for each migrator

A helper such as `adoptFromRakeDb({ lastVersion: "0042" })` could return `adopt` with the table names and the queries of its migrator.
It would replace three lines of SQL that a project copies from the guide once, and hide from its migration that `up` drops tables.
Custom table names, the apps of Django, several heads of Alembic, and tables that stay during a rolling update would each need an option, while a project edits the SQL.
The package would also have to follow the formats of other migrators, where a mistake could adopt a database that is not ready.

## A call or a command that records migrations as applied

A call such as `recordMigrations(target, history, keys)` would mark the first migration as applied without running it, as `migrate resolve --applied` of Prisma ORM and `fake` of node-pg-migrate do.
It needs neither a temporary schema nor a condition in the migration, but the deployment of every existing installation must make the call before its first `migrate`, tell such an installation from a new one, and check the structure apart from it.

## A saved description of the structure

The migration could carry a JSON of the expected structure, which `describeStructure` reads once from a database that the migrations built, so that the check only reads the target.
The JSON may go stale beside the steps, and major versions of PostgreSQL may format definitions differently, so it would fit one version of the server.

## Renaming the target schema for the check

The check could rename the target schema in its transaction and run the steps in a new schema of its name, so that steps that name the schema would work.
It requires the role to own the schema, and a step that commits, such as a script with `COMMIT`, would leave the schema of production renamed.

## Leaving the schema out of definitions

The descriptions could leave the names of both schemas out: with the described schema in the search path, PostgreSQL omits it from most definitions in their pretty form.
It still names it in the definitions of functions and statistics, and for an object that `pg_catalog` or an earlier schema hides, so each kind of definition would need a rule of its own.
