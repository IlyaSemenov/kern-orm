# Migration helpers of enums

Helpers that change enum types: PostgreSQL cannot drop a value of an enum, so undoing an added value creates the type again with the columns that use it.

- PostgreSQL rejects a value that the same transaction added with `ALTER TYPE ... ADD VALUE`, unless the transaction also created the type and did both at its top level.
  So a history whose later migrations use the value fails in an enclosing transaction, such as a test transaction or one that creates a tenant, where `migrate` runs in a savepoint; decide whether the helper creates the type again also when it adds a value, which avoids that.

## Other projects

- rake-db, has: `changeEnumValues` takes the values before and after the change, and changes them back on rollback ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.ts#L1127-L1156)).
- Kysely, differs: its builder of `ALTER TYPE` adds and renames values, and the `down` written by hand reverses them ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-type-builder.ts)).
- node-pg-migrate, differs: `addTypeValue` adds a value without a reverse ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/types/addTypeValue.ts)).
- Drizzle ORM, differs: Drizzle Kit writes the changes of the values of an enum type into a migration without a rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, differs: Prisma Migrate writes the changes of the values of an enum type into a migration without a rollback ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx)).
