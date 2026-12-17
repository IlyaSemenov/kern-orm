# Migrating every tenant

A command of the migration command line for every schema of a target whose PostgreSQL schema is a function, such as all tenants, from a list of schemas that the project gives.
The list also serves the status of every schema, which tells a project that every tenant has applied the migrations that a [baseline](../contributing/architecture/migrations.md#histories) replaces before it removes their modules.

## Other projects

- rake-db, differs: its documentation migrates tenant schemas in a loop of the application, and its command line migrates the databases of several configurations, not the tenants that it finds ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L303-L344), [docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#L236-L246)).
- Drizzle ORM, same: `migrate` applies the migrations of a configuration to one database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres/migrator.ts#L7-L13)).
- Kysely, same: a `Migrator` applies its migrations to one database ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L810-L861)).
- Prisma ORM, same: `migrate deploy` applies the migrations to the database of its configuration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- node-pg-migrate, same: a run applies the migrations with one search path ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).
