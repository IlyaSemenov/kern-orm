# Changes outside a transaction in verification

`verifyMigrations` and migration tests run in a transaction, so they check `up` and `down` of a step with [changes outside a transaction](../contributing/architecture/migrations.md#changes-outside-a-transaction), while a call outside a transaction block runs those changes instead, such as in production.

- Decide whether the verification runs them in a session on a temporary schema that it drops after, which a database created with `test: true` rejects outside [tests that commit](../contributing/architecture/testing.md#copies-of-the-database), or a project tests them on a database of its own.
- Running each change twice would check that it is safe to run again, as its contract requires.
- Decide whether the verification compares the structure that they build with the structure that `up` builds.

## Other projects

- Prisma ORM, has: `migrate dev` applies the history to a shadow database as `migrate deploy` applies it, without a transaction of its own ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L698-L710), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161)).
- rake-db-testing, same: its verification runs in a transaction ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L39-L69)), as rake-db runs every migration.
- Drizzle ORM, same: it has no verification of migrations, and `migrate` runs them in a transaction ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L207-L228)).
- Kysely, same: its `Migrator` has no verification of migrations ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, same: it has no verification of migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).
