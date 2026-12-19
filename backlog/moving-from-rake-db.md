# Moving from rake-db

A project moves its migrations from rake-db to `kern-migrations` by [adopting the schema](adopting-a-schema-of-another-migrator.md) that rake-db built: a first migration builds what its migrations of rake-db built, and on a target that rake-db built only checks the structure.
The migrations of rake-db are neither converted nor run, and the rows of its table of versions are not imported.

Preliminary decisions:

- `@kern-orm/orchid-interop` gives the check that recognizes a schema of rake-db, for the [helper of the first migration](adopting-a-schema-of-another-migrator.md#adopting-the-schema-in-the-first-migration).
  - It takes the schema and the name of the table of versions of rake-db, which a project may configure, and the complete list of the versions that the first migration stands for.
  - On a target without the table, it recognizes nothing, so that the migration runs its steps.
  - It reads the rows of the table and rejects a repeated, a missing, and an unlisted version; the greatest version or the number of rows does not tell that the list is complete.
  - It runs its statements on the database of the migration, and requires neither rake-db nor the tables of the application.
  - It must need nothing of the helper beyond its check; otherwise the check stays a recipe of the documentation.

Open questions:

- Decide whether the check compares the names of the rows of rake-db.
  Check in the supported version of rake-db how a name differs between a source and a compiled file, in a bundle, and for a migration of `pull`.
- The [comparison of structures](adopting-a-schema-of-another-migrator.md#checking-the-structure) already fails on a target that lacks a migration of rake-db that changed the structure; decide whether the check of versions is worth it, such as for migrations that changed only data, or whether the existence of the table is enough.
- Test the check against a real rake-db of the supported version: a complete table, a gap below the greatest version, repeated and unlisted versions, a configured schema and table, and rows of the application that stay.
  Record the supported version and what was learned of rake-db in [comparison](../contributing/comparison.md#topics).

## Guide

A page of the documentation on the cutover in two releases:

- The last release with rake-db applies every migration of rake-db to every target, such as [every tenant](migrating-every-tenant.md), with its [recurrent migrations](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#L299-L310), freezes the list of its versions, and stops everything that runs rake-db.
  Its commands `up` and `redo` run the recurrent migrations, while code that calls `migrate` must call `runRecurrentMigrations` after it ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/rake-db.lib.ts#L26-L45)).
- The first release with `kern-migrations` runs `migrate` on every target: its first migration adopts an existing one and builds a new one.
- The advisory lock of rake-db can keep a running rake-db out of the check, but does not replace stopping it.
