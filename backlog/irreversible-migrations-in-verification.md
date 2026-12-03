# Irreversible migrations in verification

A migration whose `down` cannot restore the structure, such as one that adds a value to an enum type, since PostgreSQL cannot remove a value of an enum, fails `verifyMigrations`.

- Preliminary decision: an option of `verifyMigrations` lists the keys of such migrations, which it applies without running their `down`, running `setup`, `up`, and `assertUp` of their migration tests.
- Decide what `rollback` and `redo` do with such a migration, such as reject before they change anything.

## Other projects

- rake-db-testing, same: its verification runs `down` and `up` of each migration, and has no mode without them ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69)).
- Prisma ORM, differs: `migrate dev` applies the history to a shadow database without rolling it back ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L19-L48)).
- Drizzle ORM, lacks: it has no verification of migrations, which have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, lacks: its `Migrator` has no verification of migrations ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, lacks: it has no verification of migrations, and `redo` runs `down` and `up` of the last migration ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).
