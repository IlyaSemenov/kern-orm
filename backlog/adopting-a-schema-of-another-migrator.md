# Adopting a schema of another migrator

[`adoptOrCreate`](../docs/migrations/adopting.md) adopts a schema that another migrator, SQL scripts, and manual changes built.
The remaining tasks are to cover the gaps in the check of the structure, and to extend the guide for a database that other code keeps using.

[Checking a database for drift](checking-a-database-for-drift.md) checks the target while other code still changes its schema.

## Example

- A production database of PostgreSQL 19 of about 215 GB, with only the schema `public`, built over 15 years by Django South migrations, by SQL files applied outside South, such as PL/pgSQL functions and triggers that maintain tables of counters, and by manual changes.
- `south_migrationhistory`, the table of versions of South, lists the applied South migrations, but its completeness proves nothing of the structure, because SQL scripts and manual changes also shaped the schema.
- South is frozen, while Django keeps running against the schema for months as an admin, its models edited by hand to follow the schema.
- New databases build the schema by running the first migration, instead of `pg_dump --schema-only` of production.
- The application connects as a role that owns the objects; another login role is a member of it and sets `role` to it.

## Checking the structure

Open questions:

- The guide tells to check a [copy of the production schema](../docs/migrations/adopting-from-a-dump.md#on-a-copy-of-the-production-schema).
  Decide how an operator checks an installation itself before the release, so that a difference does not fail its deployment, such as by a command that only reads, or by `migrate` with `count: 1` in a transaction that rolls back.
- Privileges that an installation gives to its own roles, such as to a read-only role by `ALTER DEFAULT PRIVILEGES`, differ from those of the migration.
  `acceptDifference` sees them only within the definitions of a changed object, so the [guide](../docs/migrations/adopting-from-a-dump.md#privileges) compares the texts; decide whether a difference tells apart that only privileges or the owner differ.
- Steps that name the target schema, or in a target schema with extensions an object that they do not create, reach the target.
  The check rolls back what they change there, except `setval` and `nextval`, but not before they lock the objects; decide whether to reject such steps, such as by the locks that they took.
- The steps hold a lock for each object that they create until they roll back, in the shared lock table of the server.
  The example has about 630 relations, while the default settings give 6400 slots; decide whether the guide names the limit.
- Decide whether the check bounds its wait for the locks of the target with `lock_timeout`, since describing a view or a constraint takes `AccessShareLock` on its relations until the transaction of `migrate` ends.

## Guide

Extend the guide of [moving from another migrator](../docs/migrations/adopting.md):

- [Check for drift](checking-a-database-for-drift.md) while other code still runs against the schema, such as Django as an admin.
- A login role that is a member of the owner sets `role` to the owner before migrating, such as by `ALTER ROLE ... SET role` or by the options of its connection, so that the check accepts the owner and the objects of later migrations belong to it.
