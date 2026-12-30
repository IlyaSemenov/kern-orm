# Histories and targets

## A module without a migration

A migration is the default export of a module, plain values without runtime identity, and a module that does not export one rejects when it loads, rather than being recorded as applied.

- rake-db, fails: it collected the steps of `change()` in the state of its module, so a migration that called `change` of another copy of rake-db registered nothing, and migrating recorded it as applied ([orchid-orm#765](https://github.com/romeerez/orchid-orm/issues/765)).

## Histories with the same keys

Histories with the same keys never share migrations, since the cache of loaded modules is that of the runtime.

- rake-db, same: it keeps the changes of a loaded migration by its module ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L562-L570)).

## State of a target

The table of versions of a target has a row for every key whose changes its schema has, and a call compares these keys with the keys of the history.

- Django, same: `django_migrations` has a row for every applied migration, removed when the migration is unapplied ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/recorder.py#L18-L19)).
- Rails, same: `schema_migrations` has a row for the version of every applied migration ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/schema_migration.rb#L19-L34)).
- Alembic, differs: `alembic_version` keeps only the heads of the revisions, and a step replaces the revision of its row ([source](https://github.com/sqlalchemy/alembic/blob/rel_1_20_1/alembic/runtime/migration.py#L766-L809)).
- Drizzle ORM, differs: its table has a row for every applied migration with the name of its folder, and the migrator applies the migrations whose names have no row, also one before an applied migration, ignoring rows without a migration and comparing no hashes ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L207-L228), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L20-L30)).
  The upgrade of the table of Drizzle ORM 0.45.4, which has no names, matches its rows with the migrations and rejects a row without one ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L16-L97)).
- Prisma ORM, differs: `_prisma_migrations` has a row for every attempt to apply a migration, with the checksum of its script and the times when it started, finished, and was rolled back ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L522-L537)).
- rake-db, same: it applies the migrations whose versions have no row, and accepts the rows of versions after its last migration ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L409-L485)).
- node-pg-migrate, differs: it applies the files whose names have no row and accepts the rows of migrations after its last file, but by default rejects a row whose name differs from that of the file at its position ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Detection of out-of-order migrations

`migrate` rejects a pending migration that precedes an applied one.

- Drizzle ORM, lacks: the migrator applies each migration whose name has no row, without checking the order ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L21-L30)).
- Kysely, same: by default, the executed migrations must be the first ones of the sorted migrations of its provider ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- Prisma ORM, lacks: `migrate deploy` applies each directory without a row of an applied migration, without checking the order ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/commands/src/commands/apply_migrations.rs)).
- rake-db, same: it rejects a pending version below the last applied one, unless forced ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L513-L560)).
- node-pg-migrate, same: by default, the applied migrations must have the names of the first files, and `checkOrder: false` turns the check off ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Applying out-of-order migrations

`migrate` rejects a pending migration that sorts before an applied one, rather than applying it.

- Drizzle ORM, has: the migrator applies each migration whose name has no row, also one before an applied migration ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L21-L30)).
- Kysely, has: `allowUnorderedMigrations` turns the check of the order off, and the `Migrator` applies the pending migrations ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- Prisma ORM, has: `migrate deploy` applies a directory without a row also when an applied directory has a later name ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/commands/src/commands/apply_migrations.rs)).
- rake-db, differs: `up force` rolls back the later migrations of timestamped versions and applies them again after the earlier one ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#up-or-migrate-force)).
- node-pg-migrate, has: `checkOrder: false` applies a pending file that sorts before applied ones ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Renumbering migrations

No command renumbers migrations: the author gives a migration merged from another branch a number after the migrations already applied anywhere.

- rake-db, has: `rebase` renumbers the local migrations that a pull gave the numbers of others ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#rebase)), and `change-ids` switches the numbers of the migrations between serial and timestamp prefixes ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#change-ids)).
- Drizzle ORM, same: no command renumbers migrations, which the migrator identifies by the names of their folders ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/index.ts#L110-L119)).
- Kysely, same: its `Migrator` has no command line, and sorts the migrations of its provider by name ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L582-L678)).
- Prisma ORM, same: no command renumbers migrations ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/prisma-cli-reference.mdx#prisma-migrate)).
- node-pg-migrate, same: no command renumbers migrations ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts)).

## Replacing a history

A baseline, a migration without a key in the options of the history, takes a target without keys to the state of the migrations that it replaces and records their keys; a target that has the last of them needs nothing of it, and a target that has a part of them applies the rest while the history keeps their modules.

- Django, differs: `squashmigrations` writes a migration with a name of its own and `replaces` ([source](https://github.com/django/django/blob/6.0.10/django/core/management/commands/squashmigrations.py#L134-L200)).
  Applying it records the migrations that it replaces and then itself ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L268-L277)), every `migrate` records it on a database that has applied all of them ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L294-L308)), and a database that has applied a part of them keeps running the replaced migrations ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/loader.py#L250-L270)).
- MikroORM, differs: `migration:rollup` writes one migration of the `up` and `down` bodies of the executed migrations, replaces their rows with its own in the database that it is connected to, and deletes their files ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/utils/AbstractMigrator.ts#L148-L248)).
- Rails, differs: a new database loads the dump of the schema instead of running the migrations, and `Schema.define` records the version of the dump and the versions of the migration files before it ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/connection_adapters/abstract/schema_statements.rb#L1397-L1416)); the files of old migrations can then be deleted ([docs](https://github.com/rails/rails/blob/v8.1.4.1/guides/source/active_record_migrations.md#L1662-L1667)).
- Alembic, differs: its cookbook creates the tables of a new database from the models and records the head with `stamp`, and then deletes the files of old revisions and sets `down_revision` of the earliest remaining one to `None` ([docs](https://github.com/sqlalchemy/alembic/blob/rel_1_20_1/docs/build/cookbook.rst#L17-L58)); a database whose recorded revision has no file fails ([source](https://github.com/sqlalchemy/alembic/blob/rel_1_20_1/alembic/script/base.py#L234-L239)).
- Prisma ORM, differs: its documentation deletes the directory of migrations, writes one migration with `migrate diff`, and marks it as applied on each existing database with `migrate resolve --applied` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/squashing-migrations.mdx#L72-L116)); `migrate deploy` applies the directories that have no row of an applied migration, and accepts the rows of applied migrations that have no directory ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/commands/src/commands/apply_migrations.rs#L26-L45)).
- node-pg-migrate, lacks: `fake` records migrations without running them ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L116-L119)), and its check of the order rejects applied migrations whose names differ from those of the files at their positions ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L368-L381)).
- TypeORM, lacks: `migration:run --fake` records migrations without running them ([docs](https://github.com/typeorm/typeorm/blob/1.1.3/docs/docs/migrations/08-faking.md#L1-L16)).
- Kysely, lacks: its `Migrator` rejects an executed migration that its provider lacks ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L653-L665)).
- knex, lacks: it rejects applied migrations whose files are missing, unless `disableMigrationsListValidation` is set ([source](https://github.com/knex/knex/blob/3.3.0/lib/migrations/migrate/Migrator.js#L727-L745)).
- rake-db, lacks: `pull` writes a migration of an existing database and records it as applied ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34)), and nothing replaces the migrations of a history; a request for squashing them was left open as nice to have ([orchid-orm#659](https://github.com/romeerez/orchid-orm/issues/659)).
- Drizzle ORM, lacks: `migrate` applies a baseline whose name has no row, also on a database that has its changes ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228)), and `drizzle-kit pull --init` records a migration as applied only on a database without applied migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L211-L219)).

## Rolling back a replaced history

A call that undoes every migration of a target undoes the replaced migrations together by the `down` of the baseline, and another call undoes a replaced migration by its own `down` while the history keeps its module.

- Django, differs: unapplying a squashed migration reverses its operations and removes its row and the rows of the migrations that it replaces ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L268-L292)), and migrating back to a replaced migration loads the graph without replacements while the files exist ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L42-L50)).
- MikroORM, differs: the migration of `migration:rollup` has the `down` bodies of the migrations in reverse order ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/utils/AbstractMigrator.ts#L148-L248)).
- Rails, differs: the dump of the schema has no `down`, and rolling back runs the `down` of a migration whose file is kept and whose version the load of the dump recorded ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1469-L1478)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, lacks: its `Migrator` rejects an executed migration that its provider lacks, so no baseline replaces executed migrations ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L653-L665)).
- Prisma ORM, lacks: its migrations, also one that replaces others, have no rollback ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx)).
- rake-db, lacks: nothing replaces the migrations of a history ([orchid-orm#659](https://github.com/romeerez/orchid-orm/issues/659)), so no rollback undoes them together.
- node-pg-migrate, lacks: rolling back takes the files of the applied migrations, and rejects when they are deleted ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L316-L380)).

## Adopting a schema of another migrator

When `migrate` first applies the migration of `adoptOrCreate`, it runs the steps on a target for which the condition of the project gives `false`, such as a new one.
On another target, it can require a condition of the project, such as that the previous migrator applied its last migration, and rejects a schema that does not meet it.
Then it runs an optional change of the project, such as one that drops the tables of the previous migrator, checks by default that the schema has the structure that the steps build in a temporary schema, and records the migration as applied.

- Django, differs: `migrate --fake-initial` records an initial migration without running it when the tables of the models of its `CreateModel` operations exist, and for its `AddField` operations the column or, for a many-to-many field, the intermediary table; it compares names only, and skips the models that the database does not migrate, such as unmanaged ones ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L310-L413), [docs](https://github.com/django/django/blob/6.0.10/docs/ref/django-admin.txt#L805-L814)).
  Django includes a hash of the table and column names in foreign key and index names ([source](https://github.com/django/django/blob/6.0.10/django/db/backends/base/schema.py#L1494-L1525)), and can create another index, with the suffix `_like`, for a unique or indexed text column ([source](https://github.com/django/django/blob/6.0.10/django/db/backends/postgresql/schema.py#L83-L119)), so the first migration must name them to match it.
- South, differs: `migrate --fake` records migrations without running them ([source](https://github.com/andrewgodwin/south/blob/61c5b6c6da7d260910ae293fb86adfbb28731334/south/migration/migrators.py#L202-L207)), and `convert_to_south` does so for the first migration of an app, assuming that the models match the database ([source](https://github.com/andrewgodwin/south/blob/61c5b6c6da7d260910ae293fb86adfbb28731334/south/management/commands/convert_to_south.py#L81-L95)).
  Its table of versions has a row of `app_name` and `migration` for each applied migration ([source](https://github.com/andrewgodwin/south/blob/61c5b6c6da7d260910ae293fb86adfbb28731334/south/models.py#L10-L13)), and only its commands read the table.
  It names an index of one column by the table and the column without a suffix ([source](https://github.com/andrewgodwin/south/blob/61c5b6c6da7d260910ae293fb86adfbb28731334/south/db/postgresql_psycopg2.py#L18-L33)), and includes a hash of the table names in foreign key names ([source](https://github.com/andrewgodwin/south/blob/61c5b6c6da7d260910ae293fb86adfbb28731334/south/db/generic.py#L769-L781)).
- Drizzle ORM, differs: `drizzle-kit pull --init` writes a migration of the database and records it as applied without running it, only on a database without applied migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L995-L1028), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L211-L219)).
  The generated SQL omits functions and triggers ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/ddl.ts)).
  Without `--init`, `pull` writes the SQL as a comment ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-common.ts#L81-L87)).
- Prisma ORM, differs: its baselining workflow writes the SQL of the first migration from the models with `migrate diff --from-empty --to-schema` and records it as applied with `migrate resolve --applied`, without comparing the database with that migration ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/baselining.mdx#L56-L69)).
- rake-db, differs: `pull` writes a migration of the database and records it as applied ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/pull.ts#L27-L34)).
  The migration uses the helpers of rake-db, such as `createTable`, and omits functions and triggers ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/generate/structure-to-ast.ts)).
  Its table of versions has a row of `version` and `name` for each applied migration ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/manage-migrated-versions.ts#L38-L64)).
  For `unique()` of a column, rake-db 2.37.62 built a unique index instead of a constraint, so a first migration with a `UNIQUE` constraint differed from it.
- node-pg-migrate, differs: `fake` records migrations without running them ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L116-L119)).
- Alembic, differs: `stamp` records a revision in the table of versions without running migrations ([source](https://github.com/sqlalchemy/alembic/blob/rel_1_20_1/alembic/command.py#L729-L793)).
- Kysely, lacks: its `Migrator` records a migration after running its `up` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L754-L765)).

## Histories of one schema

Each history records its migrations in a table of versions of its own, which `tableName` names, and the lock of a target belongs to that table, so that histories of one schema, such as of the application and of a package, migrate at once.

- Drizzle ORM, differs: `migrationsTable` and `migrationsSchema` name the table of a folder of migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L12-L18)), and `migrate` takes no lock ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Kysely, differs: `migrationTableName` names the table of a `Migrator` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L815-L828)), and every `Migrator` of a database takes one lock ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-adapter.ts#L6)).
- node-pg-migrate, differs: `migrationsTable` names the table of a run ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L14-L18)), and every run takes one lock unless `lockValue` gives another ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L223-L242)).
- rake-db, differs: `migrationsTable` names the table of a configuration, and every configuration takes one lock unless it sets its own `migrationLockKey` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L249-L264)).
- Prisma ORM, lacks: the schema engine records the migrations of a schema in `_prisma_migrations` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39)), from the one directory of migrations of the configuration ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/config/src/PrismaConfig.ts#L49-L53)).

## History table of a chosen name

`tableName` names the table of versions of a history.

- Drizzle ORM, same: `migrationsTable` names the table, and `migrationsSchema` its schema ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L12-L18)).
- Kysely, same: `migrationTableName` names the table ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L810-L861)).
- Prisma ORM, lacks: the schema engine records migrations in `_prisma_migrations` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39)).
- rake-db, same: `migrationsTable` names the table, also with a schema ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L245-L252)).
- node-pg-migrate, same: `migrationsTable` names the table, and `migrationsSchema` its schema ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L261-L314)).

## The same migrations for any schema

`migrate` applies a history to the schema of the `Db` or of `schemaName`, such as of a tenant, and creates the schema and its table of versions when they are missing.

- Drizzle ORM, differs: `migrationsSchema` creates and names the schema of its table, and the SQL of the migrations applies to the schemas that it names or to the search path of the connection ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Kysely, differs: `migrationTableSchema` creates and names the schema of its table, and the migrations apply to the schemas that they name or to the search path of the connection ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L810-L861)).
- Prisma ORM, differs: the connection URL names the default schema, and SQL that names a schema does not follow it ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L297-L330)).
- rake-db, same: `transactionSearchPath` sets the search path of the migrations, such as to the schema of a tenant, and `migrationsTable` names a table of versions in that schema, which is created when missing ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L86-L112)).
- node-pg-migrate, same: `schema` sets the search path of the migrations, and `createSchema` creates the schema ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts)).

## Migrations of a package

A history takes its migrations by key as functions that import their modules, so that a package bundles them with its code, and a call loads only the modules of the migrations that it applies or rolls back.

- rake-db, same: `migrations` takes the modules of the migrations by key as functions that import them ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L207-L217)), and it loads a module when it applies or rolls back its migration ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L478-L481)).
  A migration that calls `change` of another copy of rake-db, such as of a package, must export it as default ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L85-L113)).
- Kysely, differs: a `Migrator` takes a `MigrationProvider`, which returns every migration as an object of functions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L948-L965)), and the application can implement one ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L50-L52)).
- Drizzle ORM, differs: `migrate` reads the SQL files of the migrations from the directory `migrationsFolder` at run time ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- node-pg-migrate, differs: the runner loads the migration files of the directory in `dir`, or, with `useGlob`, of the paths that match the patterns in `dir` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L34-L41), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L176-L195)).
- Prisma ORM, lacks: Prisma Migrate applies the one directory of migrations of the configuration ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/config/src/PrismaConfig.ts#L49-L53)), and records them in `_prisma_migrations` of the schema ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39)).
