# Moving from rake-db

A project moves its migrations from rake-db to `kern-migrations` by [adopting the schema](../docs/migrations/adopting.md) that rake-db built, which `adopt.when` recognizes by its table of versions.
The migrations of rake-db are neither converted nor run, and the rows of its table of versions are not imported.

Open questions:

- The check compares only the structure, so it misses a skipped migration of rake-db that changed only data.
  Decide whether the guide shows an `adopt.when` callback that checks the versions of rake-db.
  The greatest version or the number of rows does not tell that the list is complete.
- Test the adoption against a real rake-db of the supported version, and record the version and what was learned of rake-db in [comparison](../contributing/comparison.md#topics).

## Guide

Extend the page of the documentation with the cutover in two releases:

- The last release with rake-db applies every migration of rake-db to every target, such as [every tenant](migrating-every-tenant.md), with its [recurrent migrations](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#L299-L310), and stops everything that runs rake-db.
  Its commands `up` and `redo` run the recurrent migrations, while code that calls `migrate` must call `runRecurrentMigrations` after it ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/rake-db.lib.ts#L26-L45)).
- The first release with `kern-migrations` runs `migrate` on every target: its first migration adopts an existing one and builds a new one.
- The advisory lock of rake-db can keep a running rake-db out of the check, but does not replace stopping it.
