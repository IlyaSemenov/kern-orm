# Scope of the migrator

## Generating migrations and tables

The migrator applies migrations of SQL text, and generates neither migrations from tables nor tables from the database; `new --from-dump` of its command line converts a dump of `pg_dump` into a migration.

- Drizzle ORM, has: `drizzle-kit generate` generates migrations from tables, by their difference from the combined state of the snapshots of the migrations that no other migration follows ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-postgres.ts#L43-L111)), and `drizzle-kit pull` generates table declarations from the database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/pull-postgres.ts)).
- Prisma ORM, has: `prisma migrate dev` generates SQL migrations from the models ([docs](https://www.prisma.io/docs/cli/v7/migrate/dev)).
- Kysely, same: its `Migrator` applies migrations written by hand ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- kysely-codegen, has: it generates TypeScript types for Kysely from the database ([docs](https://github.com/RobinBlomberg/kysely-codegen/blob/0.20.0/README.md)).
- node-pg-migrate, same: `create` writes a migration from a template ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L64-L66)).
- Orchid ORM, has: `db g` generates migrations from tables ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/generate-migrations.md)), and `db pull` tables from the database ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#pull)).

## Tables pushed to the database

The migrator changes a database only by migrations.

- Drizzle ORM, has: `drizzle-kit push` compares the tables with the database and applies the difference to the database, and asks in a terminal before statements that lose data unless `--force` is set ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/push-postgres.ts#L122-L185)).
- Prisma ORM, has: `prisma db push` applies the models to the database without migrations and without `_prisma_migrations`, and rejects a change that loses data without `--accept-data-loss` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/prototyping-your-schema.mdx#L9-L20)).
- Kysely, same: its `Migrator` applies migrations written by hand ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L24-L28)).
- rake-db, same: its commands create and drop databases, and create, apply, and roll back migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md)).
- node-pg-migrate, same: its commands create, apply, and roll back migrations ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L62-L72)).

## Column types of migrations

Migrations and their helpers take SQL text.

- rake-db, has: `createTable` and `changeTable` take column types ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#createtable-droptable)).
- Kysely, differs: `addColumn` of its schema builder takes the type as a string, such as `'varchar(50)'`, or as `sql` of another type, and its constraints as calls of a builder, such as `notNull()` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/create-table-builder.ts#L112-L127)).
- node-pg-migrate, differs: `createTable` takes each column as its type, which it passes to PostgreSQL as it is, or as an object of its type and options, such as `notNull` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/columns.md#L32-L58)), and the `shorthands` of a migration name such objects for later migrations ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L23-L47)).
- Drizzle ORM, differs: a migration is a file of SQL, which `drizzle-kit generate` writes from the column types of the tables ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-postgres.ts#L43-L111)).
- Prisma ORM, differs: a migration is a file of SQL, which `prisma migrate dev` generates from the models ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/cli/v7/migrate/dev.mdx#L27-L32)).

## Names in migrations

Migrations take the names of the database, such as `form_id`, and `findSchemaMismatches` checks the database after migrating against the tables of a `Db`.

- rake-db, has: `snakeCase` converts the column names of `createTable` and `changeTable` to snake case ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#L354-L358), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.utils.ts#L48-L54)), but neither the names of tables nor those in SQL of `db.query`.
- node-pg-migrate, has: `decamelize` converts the names of tables, columns, and other objects that its operations take, such as `formId` to `form_id` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L106), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migrationBuilder.ts#L854-L857)), but not the SQL of `pgm.sql`.
- Kysely, has: `CamelCasePlugin` of the `Kysely` instance of a `Migrator` converts the names of the schema builder too, such as `camelPerson` to `camel_person` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/test/node/src/camel-case.test.ts#L225-L236)), but not those in `sql` text.
- Drizzle ORM, differs: a migration is a file of SQL with the names of the database, which `drizzle-kit generate` takes from the tables, such as from the keys of columns that `snakeCase` converts ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/casing.ts#L5-L12)).
- Prisma ORM, differs: a migration is a file of SQL with the names of the database, which `prisma migrate dev` takes from `@map` and `@@map` of the models ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/database-mapping.mdx#L16-L20)).

## Commands that create and drop databases

No command creates or drops a database: the application uses the tools of PostgreSQL, such as `createdb`.

- rake-db, has: commands that create, drop, or reset a database ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#create-and-drop-a-database)).
- Prisma ORM, has: `migrate reset` drops and creates the development database or its schema ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-reset)), and `migrate deploy` creates the database when it does not exist ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#migrate-deploy)).
- Drizzle ORM, same: no command of Drizzle Kit creates or drops a database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, same: its schema builder creates schemas and tables, not databases ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)).
- node-pg-migrate, same: the runner connects to an existing database, and `createSchema` creates a schema in it ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).

## Seed commands

No command runs seeds: the application runs seeds of its own.

- Prisma ORM, has: `prisma db seed` runs the seed command of the configuration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#db-seed)).
- kysely-ctl, has: its `seed` commands create and run seeds of Kysely ([docs](https://github.com/kysely-org/kysely-ctl/blob/v0.22.0/README.md#seed)).
- rake-db, differs: an application registers a seed function as a command of the rake-db command line ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#seeds)).
- Drizzle ORM, same: Drizzle Kit has no seed command ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, same: its `Migrator` has no seeds ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).
- node-pg-migrate, same: it has no seed command ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts)).

## Databases other than PostgreSQL

The migrator supports PostgreSQL alone.

- Drizzle ORM, has: Drizzle Kit also migrates MySQL, SQLite, and other databases ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, has: its `Migrator` runs on the dialect of its `Kysely` instance, such as of MySQL or SQLite ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L502-L580)).
- Prisma ORM, has: Prisma Migrate also migrates MySQL, SQLite, and SQL Server ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/supported-databases.mdx)).
- rake-db, same: its adapters connect to PostgreSQL ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#setup)).
- node-pg-migrate, same: it runs over node-postgres ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).
