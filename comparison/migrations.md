# Migrations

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

## Rolling back a replaced history

A call that undoes every migration of a target undoes the replaced migrations together by the `down` of the baseline, and another call undoes a replaced migration by its own `down` while the history keeps its module.

- Django, differs: unapplying a squashed migration reverses its operations and removes its row and the rows of the migrations that it replaces ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L268-L292)), and migrating back to a replaced migration loads the graph without replacements while the files exist ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L42-L50)).
- MikroORM, differs: the migration of `migration:rollup` has the `down` bodies of the migrations in reverse order ([source](https://github.com/mikro-orm/mikro-orm/blob/v7.2.11/packages/core/src/utils/AbstractMigrator.ts#L148-L248)).
- Rails, differs: the dump of the schema has no `down`, and rolling back runs the `down` of a migration whose file is kept and whose version the load of the dump recorded ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1469-L1478)).

## Migrating inside a transaction

`migrate` given the database of a transaction applies the migrations in that transaction, which commits or rolls them back.
It creates the schema and the table of versions that it found missing with `IF NOT EXISTS` under its lock, so that creating them does not fail when something else has created them meanwhile, which would abort an enclosing transaction.

- rake-db, same: `migrate` runs on the adapter of the current transaction, where its own transaction is a savepoint ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L174-L183), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/adapters/adapter.ts#L810-L834)), and its documentation states that it starts no transaction inside one ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L310)).
- Kysely, same: a `Migrator` given a transaction runs the migrations in it without `BEGIN` and `COMMIT` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L555-L569)), and takes and releases a session advisory lock in it ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-adapter.ts#L18-L39)).
- Drizzle ORM, same: on node-postgres and postgres.js, `migrate(tx, config)` runs the migrations by `tx.transaction` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg.ts#L11-L20)), which starts a savepoint ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/node-postgres/session.ts#L149-L170), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres-js/session.ts#L172-L190)).
- Prisma ORM, lacks: Prisma Migrate applies migrations in a schema engine of its own, over a connection that the engine opens from the URL of the configuration ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/migrate/src/Migrate.ts#L48-L55), [source](https://github.com/prisma/prisma/blob/7.10.1/packages/migrate/src/SchemaEngineCLI.ts#L389-L405)).
- node-pg-migrate, lacks: its runner sends `BEGIN` and `COMMIT` on the client of `dbClient` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L492-L507), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L355-L378)).

## Migrating in a transaction of another library

`migrate` inside an external transaction of a database, or given the database of `runInExternalTransaction`, applies the migrations in a transaction of another library, on its connection that the library gives, such as of postgres.js or of Orchid ORM, or an object with `execute` and `executeScript` for another client.

- Drizzle ORM, lacks: `drizzle` of the client that `sql.begin` of postgres.js passes writes the serializers of `client.options`, which that client lacks ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/postgres-js/driver.ts#L29-L31)), and over a client of node-postgres in a transaction, `migrate` sends `begin` and `commit` on it ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/node-postgres/session.ts#L80-L130)).
- Kysely, lacks: its dialect of PostgreSQL takes a pool ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-dialect-config.ts#L68-L87)), and its driver begins and commits transactions on the connections of the pool ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-driver.ts#L77-L117)).
- Prisma ORM, lacks: Prisma Migrate connects by the URL of its configuration, which has no option of a driver adapter since Prisma ORM 7 ([docs](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference)).
- rake-db, lacks: `migrate` takes an instance of Orchid ORM or an adapter of pqb ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/utils.ts#L3-L9)), which creates a pool of its own ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/adapters/adapter.ts#L335-L382)).
- node-pg-migrate, lacks: `dbClient` takes a client of node-postgres ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L154-L165)), on which the runner sends `BEGIN` and `COMMIT`.

## Locks of targets

The lock of migrating belongs to the target, so that different targets, such as tenants, migrate at once.

- rake-db, fails: it locked every target with one key, unless each configuration set its own `migrationLockKey`, so a test run that migrated in a transaction blocked every other run until it ended ([orchid-orm#771](https://github.com/romeerez/orchid-orm/issues/771), [docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#L33-L34)).
- Kysely, differs: it locks every migration of a database with one key ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-adapter.ts#L6)).
- Prisma ORM, differs: the schema engine locks every migration of a database with one key ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L363-L388)).
- Drizzle ORM, lacks: `migrate` takes no lock ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- node-pg-migrate, differs: it locks every migration of a database with one key, unless `lockValue` gives another ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L223-L227)).
- Rails, differs: its lock belongs to the database, so a migration of one schema rejects while another schema migrates ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1626-L1629)).

## Histories of one schema

Each history records its migrations in a table of versions of its own, which `tableName` names, and the lock of a target belongs to that table, so that histories of one schema, such as of the application and of a package, migrate at once.

- Drizzle ORM, differs: `migrationsTable` and `migrationsSchema` name the table of a folder of migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L12-L18)), and `migrate` takes no lock ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)).
- Kysely, differs: `migrationTableName` names the table of a `Migrator` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L815-L828)), and every `Migrator` of a database takes one lock ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-adapter.ts#L6)).
- node-pg-migrate, differs: `migrationsTable` names the table of a run ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L14-L18)), and every run takes one lock unless `lockValue` gives another ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L223-L242)).
- rake-db, differs: `migrationsTable` names the table of a configuration, and every configuration takes one lock unless it sets its own `migrationLockKey` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L249-L264)).
- Prisma ORM, lacks: the schema engine records the migrations of a schema in `_prisma_migrations` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39)), from the one directory of migrations of the configuration ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/config/src/PrismaConfig.ts#L49-L53)).

## Migrations of a package

A history takes its migrations by key as functions that import their modules, so that a package bundles them with its code, and a call loads only the modules of the migrations that it applies or rolls back.

- rake-db, same: `migrations` takes the modules of the migrations by key as functions that import them ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-programmatic-use.md#L207-L217)), and it loads a module when it applies or rolls back its migration ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L478-L481)).
  A migration that calls `change` of another copy of rake-db, such as of a package, must export it as default ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L85-L113)).
- Kysely, differs: a `Migrator` takes a `MigrationProvider`, which returns every migration as an object of functions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L948-L965)), and the application can implement one ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L50-L52)).
- Drizzle ORM, differs: `migrate` reads the SQL files of the migrations from the directory `migrationsFolder` at run time ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- node-pg-migrate, differs: the runner loads the migration files of the directory in `dir`, or, with `useGlob`, of the paths that match the patterns in `dir` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L34-L41), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L176-L195)).
- Prisma ORM, lacks: Prisma Migrate applies the one directory of migrations of the configuration ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/config/src/PrismaConfig.ts#L49-L53)), and records them in `_prisma_migrations` of the schema ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/lib.rs#L39)).

## Migrations outside a transaction

A step with `outsideTransaction` runs alone outside a transaction: the migrations before it commit first, the migrator records it after its change, and the migrations after it share a transaction of their own.

- rake-db, lacks: it runs every migration in a transaction, of the whole call or of each migration ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L67)).
- Drizzle ORM, lacks: on node-postgres and postgres.js, `migrate` runs every pending migration in one transaction ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228)), where PostgreSQL rejects `CREATE INDEX CONCURRENTLY` ([drizzle-orm#860](https://github.com/drizzle-team/drizzle-orm/issues/860)), so indexes have no `.concurrently()` ([changelog](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md#L161)).
  Over Xata HTTP, which has no transactions, it runs every statement on its own ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/xata-http/migrator.ts#L15-L30)).
- Kysely, differs: `disableTransactions` runs every migration of a call outside a transaction ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L552-L579)).
- Django, differs: a migration with `atomic = False` runs outside a transaction, and every other migration in a transaction of its own ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L253-L262)).
- node-pg-migrate, same: a migration that calls `noTransaction()` commits the transaction of the migrations before it, runs outside a transaction, and starts a transaction for those after it ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L355-L363)).
- Rails, differs: a migration with `disable_ddl_transaction!` runs outside a transaction, and every other migration in a transaction of its own ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1594-L1604)).
- Prisma ORM, differs: the schema engine runs each statement of a migration on its own, outside a transaction, so that `CREATE INDEX CONCURRENTLY` runs ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/connector/native/mod.rs#L150-L161)), and a migration that fails stays partly applied ([docs](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/patching-and-hotfixing)).

## Migrations outside a transaction inside a transaction

In a transaction block, such as a transaction that creates a tenant, a test transaction, or the verification, a step with `outsideTransaction` runs its `up` and `down` instead, so that its history applies there.

- Django, differs: `AddIndexConcurrently` rejects in an atomic block, such as of an atomic migration or an enclosing `atomic` ([source](https://github.com/django/django/blob/6.0.10/django/contrib/postgres/operations.py#L114-L120)).
- Kysely, differs: a migrator given a transaction rejects `disableTransactions` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L555-L569)), and a migration can check `db.isTransaction` to choose its statements ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/kysely.ts#L622-L629)), but runs outside a transaction only when `disableTransactions` applies to the whole call ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L552-L579)).
- node-pg-migrate, lacks: a migration with `noTransaction()` runs the same statements in every run, and in a run with `singleTransaction` the runner sends `COMMIT` before it ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L355-L368)).
- Drizzle ORM, lacks: on node-postgres and postgres.js, `migrate` runs every migration in a transaction ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228)).
- rake-db, lacks: it runs every migration in a transaction ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L67)).
- Prisma ORM, lacks: Prisma Migrate applies migrations over a connection of its own ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/migrate/src/SchemaEngineCLI.ts#L389-L405)), so no transaction of the application contains them.

## Waiting for the lock of a target

Outside a transaction block, the migrator waits for the lock of a target by trying `pg_try_advisory_lock` in a session after pauses, since a process that waits in `pg_advisory_lock` keeps a snapshot, which `CREATE INDEX CONCURRENTLY` of the process that holds the lock waits for, so they deadlock.

- Kysely, differs: it waits in `pg_advisory_lock` of a session, with a `lock_timeout` of an hour ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-adapter.ts#L18-L32)).
- node-pg-migrate, differs: it rejects when another process holds the lock, or, with `advisoryLockMode: 'wait'`, waits in `pg_advisory_lock` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L223-L242)).
- Prisma ORM, differs: the schema engine waits in `pg_advisory_lock` for 10 seconds and then fails ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres.rs#L363-L388)), and the command must run again ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/development-and-production.mdx#L113-L129)).
- rake-db, differs: it waits in `pg_advisory_xact_lock` of the transaction of the run ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/common.ts#L164-L165), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L440)).
- rake-db, fails: it reads the versions before it takes the lock ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L210-L218), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L440-L466)), so a process that waited for the lock runs the migrations that the process before it applied ([orchid-orm#940](https://github.com/romeerez/orchid-orm/issues/940)).
  With `transaction: 'per-migration'` outside a transaction of the application, it runs `pg_advisory_xact_lock` outside a transaction ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L174-L183)), where the lock ends with its statement ([orchid-orm#941](https://github.com/romeerez/orchid-orm/issues/941)).
- Rails, differs: it rejects with `ConcurrentMigrationError` when another process holds the lock ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1610-L1614)).
- Drizzle ORM, lacks: `migrate` takes no lock ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L163-L228)), so calls of `migrate` at once applied each migration several times ([drizzle-orm#874](https://github.com/drizzle-team/drizzle-orm/issues/874)).

## Failures outside a transaction

The migrator records a migration outside a transaction after its change in a statement of its own, and the next `migrate` runs a change that failed again, so the change must be safe to run again.

- Kysely, same: with `disableTransactions`, it records a migration after its `up` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L757-L765)).
- Django, same: it records a migration with `atomic = False` after its operations ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/executor.py#L253-L262)).
- node-pg-migrate, same: it records a migration with `noTransaction()` after its steps ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L353)).
- Rails, same: it records a migration with `disable_ddl_transaction!` after it runs ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/migration.rb#L1544-L1547)).

## Indexes that a failed concurrent build left

`createIndex` with `concurrently` checks the catalog before it builds: it drops an index of its name that is not valid, which a failed `CREATE INDEX CONCURRENTLY` leaves, and counts a valid one as built, which an attempt whose record failed has left.

- Drizzle ORM, lacks: Drizzle Kit builds every index without `CONCURRENTLY` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L512-L549)), since `migrate` runs migrations in a transaction ([changelog](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.6.md#L161)).
- Kysely, lacks: `createIndex()` has no concurrent build, and its `ifNotExists()` keeps an index that is not valid ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/create-index-builder.ts#L43-L47)).
- Kysely 0.30.0-beta.2, differs: its documentation drops the index with `drop index concurrently if exists` before every build, since `IF NOT EXISTS` keeps an index that is not valid ([source](https://github.com/kysely-org/kysely/blob/v0.30.0-beta.2/site/docs/migrations.mdx?plain=1#L134-L171)).
- Django, lacks: `AddIndexConcurrently` builds without checking for an index of its name, so it fails on the index that a failed build left, and `RemoveIndexConcurrently` drops with `IF EXISTS` ([source](https://github.com/django/django/blob/6.0.10/django/db/backends/postgresql/schema.py#L21-L26)).
- node-pg-migrate, lacks: `createIndex` with `concurrently` and `ifNotExists` builds with `CREATE INDEX CONCURRENTLY IF NOT EXISTS`, which keeps an index that is not valid ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/indexes/createIndex.ts#L74-L85)).
- Rails, fails: after a build failed with a lock timeout, `add_index` with `algorithm: :concurrently, if_not_exists: true` accepted the index that the build left not valid, and the issue was closed as not one of Rails ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/connection_adapters/abstract/schema_creation.rb#L106-L122), [rails#52583](https://github.com/rails/rails/issues/52583)).
  A migration can check the index with `index_exists?(table, columns, valid: true)`, which `add_index` does not call ([source](https://github.com/rails/rails/blob/v8.1.4.1/activerecord/lib/active_record/connection_adapters/abstract/schema_statements.rb#L100-L105)).

## Parameters of a function

`defineFunction` takes each parameter by its name as its type, or as an object of its type, mode, and default, and the rollback of `createFunction` drops the function by the parameters without their defaults, which `DROP FUNCTION` rejects.

- node-pg-migrate, same: `createFunction` takes each parameter as a string or as an object of `mode`, `name`, `type`, and `default`, and its reverse `dropFunction` removes `default` of an object ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/dropFunction.ts#L25-L33)).

## Replacing a function

`replaceFunction` takes the definition before and after the change, replaces it with `CREATE OR REPLACE FUNCTION`, and restores the previous definition on rollback.

- node-pg-migrate, fails: `createFunction` with `replace: true` builds `CREATE OR REPLACE FUNCTION` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/createFunction.ts#L82-L86)), and its reverse is `dropFunction` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/createFunction.ts#L92)), so rolling back a migration that replaces a function drops it.

## SQL of a migration

A migration is a module of code, whose steps take SQL that applies a change and optional SQL that undoes it, beside the steps of helpers.

- Drizzle ORM, differs: a migration is a folder with `migration.sql`, which `migrate` reads and splits at `--> statement-breakpoint`, without SQL that undoes it ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L50-L67)), and `drizzle-kit generate --custom` writes an empty one for SQL of your own ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-common.ts#L89-L94)).
- Prisma ORM, differs: a migration is a folder with `migration.sql` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/migration-histories.mdx#L9-L11)), and `migrate dev --create-only` writes one to edit before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L63-L69)).
  After a failed migration, you can generate SQL that undoes its changes of the schema with `migrate diff`, but not SQL added by hand, and run it with `db execute` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx#L9-L23)).
  To revert a migration that succeeded, you create a new migration instead ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx#L21)).
- Kysely, differs: a migration is a module of an `up` function and an optional `down` function ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L16-L26)), which run SQL with `sql` templates ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L72-L80)).
  Its `FileMigrationProvider` loads only modules of JavaScript and TypeScript ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/file-migration-provider.ts#L61-L70)), and a `MigrationProvider` of your own can build migrations from other files ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L50-L52)).
- rake-db, differs: a migration is a module whose `change` callbacks run SQL with `db.query` and check `up` for the direction ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L10-L22)), and it rejects migration files other than `.ts`, `.js`, and `.mjs` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migrations-set.ts#L242-L250)).
- node-pg-migrate, has: a migration is a module whose `up` and `down` run SQL with `pgm.sql` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/misc.md#L3-L16)), or a SQL file whose comments `-- Up Migration` and `-- Down Migration` start its sections, and whose rollback rejects without the down section ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/sqlMigration.ts#L5-L50)).
  With the loader `sql` in `migrationLoaderStrategies`, files `.up.sql` and `.down.sql` make a migration instead ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migration-loading-strategies.md#L28-L49)).

## Code in a migration

The `up` and `down` of a step can be functions, which take the database of the migration and run in its transaction, in order with the other steps.

- Kysely, same: `up` and `down` take a `Kysely` instance ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L24-L28)), which on PostgreSQL is the transaction of the call, unless `disableTransactions` is set ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L552-L579)).
- rake-db, same: `db` of `change` is a query builder on the transaction of the run, with `db.query` for SQL ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L48-L80), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L627-L649)).
- node-pg-migrate, differs: `pgm.db.query` and `pgm.db.select` run at once on the connection of the migration ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/misc.md#L32-L40)), while the operations of `pgm` queue their SQL ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L49-L51)), which runs after `up` returns ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migration.ts#L339-L378)).
  So a query runs even when operations queued before it still wait.
  These queries run outside a transaction unless the run has `singleTransaction` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L492-L507)), which the command line sets by default ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L102)).
- Drizzle ORM, lacks: `migrate` runs only the SQL of `migration.sql` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/up-migrations/pg-program.ts#L222-L228)).
- Prisma ORM, lacks: a migration is a file of SQL, and its guide of data migrations shows how to run a separate script that uses Prisma Client between two migrations, in a transaction of its own ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/guides/v7/database/data-migration.mdx#L130-L190)).

## Steps without a rollback

Rolling back a migration skips a step without `down`, such as a change of data, and undoes its other steps.

- rake-db, same: rolling back skips a statement that a `change` runs only when `up` is true ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L55-L80)), while the reversible methods of `db` undo the other calls ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L627-L649)).
- Kysely, differs: a migration has one `down` written by hand, which can leave out a change that cannot be undone, and a migration without `down` is skipped on rollback and stays recorded as executed ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L694-L720)).
- node-pg-migrate, differs: a `down` written by hand can leave out a change that cannot be undone, and without `down`, rolling back reverses the operations of `up` and rejects when one has no reverse, such as `pgm.sql` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migrationBuilder.ts#L834-L852)); `down = false` rejects a rollback of the migration ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L53-L58)).
- Drizzle ORM, lacks: a migration is a file of SQL without a rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L50-L67)).
- Prisma ORM, lacks: a migration is a file of SQL without a rollback, and you can run SQL that undoes a migration by hand only after the migration failed ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx#L21-L22)).

## Helpers of steps

A step is a plain value of a change and its optional rollback, so a function that returns a step is a helper whose rollback comes with it, and `invertStep` and `combineSteps` build a step from the steps that other helpers return.

- rake-db, differs: the callback of `change` takes `db` and `up` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L10-L22)), and the reversible methods of `db`, such as `createTable` and `dropTable`, run their inverse on rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L123)), so a function of `db` called in `change` rolls back with it, as far as it calls reversible methods or checks `up` for other statements, such as `db.query`, and runs its calls in their order rather than in reverse ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/commands/migrate-or-rollback.ts#L627-L649)).
- node-pg-migrate, differs: a migration without `down` rolls back by the reverses of the operations of `pgm` that its `up` called, in reverse order ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L52-L58), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migrationBuilder.ts#L835-L852)), so a function that calls them rolls back with the migration; `pgm.sql` has no reverse, `pgm.enableReverseMode()` reverses the operations that the builder adds after it ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migrationBuilder.ts#L996-L1003)), and nothing gives the inverse of a helper as a step among other operations.
- Kysely, lacks: a migration is an object of an `up` function and an optional `down` function ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L16-L26)), and nothing combines or inverts them.
- Drizzle ORM, lacks: a migration is a file of SQL without a rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, lacks: a migration is a file of SQL without a rollback, and its documentation writes the rollback of a failed migration with `migrate diff`, but not of SQL added by hand ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx#L17-L26)).

## Helpers of common objects

Helpers build the changes of tables, columns, constraints, indexes, sequences, enum types, views, and functions with their rollback, and a drop helper takes the definition of what it drops, from which rolling back creates it again.

- rake-db, lacks: the methods of `db` in `change`, such as `createTable`, `changeTable`, `addIndex`, `createEnum`, and `createView`, roll back, and a drop method creates the object again on rollback from the definition that it takes ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L117-L123)), but none changes a sequence or a function ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md)).
- node-pg-migrate, lacks: the operations of `pgm` change all of these objects, and a migration without `down` rolls back some of them, such as `createTable`, `addColumns`, and `renameColumn`, but not others, such as `dropTable`, `alterColumn`, and `addTypeValue` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L52-L58), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/dropTable.ts#L11-L23), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/types/addTypeValue.ts#L17-L35)), which require a `down` written by hand.
- Kysely, lacks: its schema builder builds the changes of tables, columns, constraints, indexes, enum types, and views, but not of sequences and functions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)), and a migration has a `down` written by hand ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L24-L28)).
- Drizzle ORM, differs: `drizzle-kit generate` writes a migration without a rollback from the declarations of tables, enum types, views, and sequences, and a schema declares no functions ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)).
- Prisma ORM, differs: `prisma migrate dev` writes a migration without a rollback from the models, with their columns, keys, unique constraints, indexes, and enum types, but not check constraints ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/database-features.mdx#L20-L34)), views, or functions ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)), and sequences only as `SERIAL` columns of `autoincrement()` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L586-L591)).
  It writes a renamed column as a drop and an add, which a migration edited by hand renames instead ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L30-L36)).

## Helpers of triggers

`createTrigger` creates a trigger of a definition that names its function and drops the trigger alone on rollback, `dropTrigger` creates the trigger again from its definition on rollback, and `changeTriggerModes` enables and disables triggers of a table in one `ALTER TABLE` and restores their modes on rollback; application code reads the modes with `readTriggerModes` and changes them with the statement of `buildTriggerModesSql`.

- node-pg-migrate, differs: `createTrigger` and `renameTrigger` roll back, and `dropTrigger` builds no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/triggers.md)).
  Given only the name of a function, rolling back `createTrigger` drops only the trigger; given the definition of a function, `createTrigger` also creates the function, or replaces it with `replace`, and rolling back drops the function too ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/triggers/createTrigger.ts#L94-L117)).
  Its `constraint`, `deferrable`, and `deferred` create a constraint trigger, which kern-migrations lacks ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/triggers/createTrigger.ts#L79-L89)).
  Its operations of triggers are `createTrigger`, `dropTrigger`, and `renameTrigger` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/triggers/index.ts)), so a migration enables or disables a trigger with `pgm.sql`, whose `down` is written by hand ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/misc.md#L3-L16)).
- rake-db, lacks: no method of `db` creates, enables, or disables a trigger; a migration runs SQL with `db.query` in `change`, checking `up` for its rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L55-L80)).
- Kysely, lacks: its schema builder has no builder of triggers ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)), and its builder of `ALTER TABLE` has no action that enables or disables one ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts)), so a migration runs SQL with `sql`.
- Drizzle ORM, lacks: a schema declares no triggers ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)), so the SQL that creates, enables, or disables one goes into a migration that `drizzle-kit generate --custom` creates.
- Prisma ORM, lacks: triggers are among the features that Prisma Migrate does not change, whose SQL goes into a migration edited before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)).

## Extensions created by migrations

`createExtension` creates an extension, also in a schema of its own, which it creates when needed, and rolling back keeps the extension, since other schemas may use it.

- rake-db, differs: `createExtension` creates the extension in the schema that qualifies its name, such as `extensions.pg_trgm`, without creating the schema, and drops the extension on rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L903-L917), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.ts#L1885-L1918)).
- node-pg-migrate, differs: `createExtension` creates the extension in the schema of its option `schema`, without creating the schema, and drops the extension on rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/extensions.md#L3-L28), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/extensions/createExtension.ts#L34)).
- Prisma ORM, differs: with the preview feature `postgresqlExtensions`, `prisma migrate dev` creates the extensions of `extensions` of the datasource ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/native-database-functions.mdx#L17-L32)), each in the schema of its argument `schema`, such as `postgis(schema: "extensions")` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/psl/psl-core/src/builtin_connectors/postgres_datamodel_connector.rs#L192-L200), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L100-L124)).
  It creates that schema before the extension when `schemas` of the datasource lists the schema ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/sql_schema_calculator.rs#L58-L74), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/sql_migration.rs#L459-L463)), and removing an extension from `extensions` leaves the extension installed ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/schema_differ.rs#L273-L305)).
  Without the preview feature, add `CREATE EXTENSION` to a migration that `prisma migrate dev --create-only` creates ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/postgresql-extensions.mdx#L17-L35)).
- Drizzle ORM, lacks: a schema declares no extensions ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)), so `CREATE EXTENSION` goes into a migration that `drizzle-kit generate --custom` creates empty ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-common.ts#L89-L94)).
- Kysely, lacks: its schema builder has no builder of extensions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)), so a migration runs `CREATE EXTENSION` with `sql`.

## Verifying a history

Verification applies each migration, rolls it back and requires the structure that the migration found, and applies it again.

- rake-db-testing, lacks: it checks only the applied versions after each step, so it misses a `down` that leaves a change that `up` makes again without an error, such as `SET NOT NULL` ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/verify-migrations.ts#L53)).
- node-pg-migrate, lacks: `redo` rolls back the last migration and applies it again without checking the structure ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/bin/node-pg-migrate.ts#L655-L659)).
- Prisma ORM, lacks: its migrations have no rollback, and `migrate dev` runs them in a shadow database and compares its structure with the development database, to find changes made outside the migrations ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database.mdx#L29-L36)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)), and `drizzle-kit check` compares the schema with the snapshots of the migrations ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/check-postgres.ts#L11-L30)).
- Kysely, lacks: its `Migrator` applies and rolls back migrations without checking the structure ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx)).

## Tables in migration tests

The callbacks of a migration test take the database of the migration, so their SQL names tables without a schema.

- rake-db-testing, differs: its scenarios name tables with `schemaRef` ([source](https://github.com/IlyaSemenov/rake-db-testing/blob/v0.3.0/src/migration-scenario.ts#L17)).

## Generating migrations and tables

The migrator applies migrations of SQL text, and generates neither migrations from tables nor tables from the database.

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

Migrations take the names of the database, such as `form_id`, and `findTableMismatches` checks the database after migrating against the tables of a `Db`.

- rake-db, has: `snakeCase` converts the column names of `createTable` and `changeTable` to snake case ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#L354-L358), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.utils.ts#L48-L54)), but neither the names of tables nor those in SQL of `db.query`.
- node-pg-migrate, has: `decamelize` converts the names of tables, columns, and other objects that its operations take, such as `formId` to `form_id` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L106), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/migrationBuilder.ts#L854-L857)), but not the SQL of `pgm.sql`.
- Kysely, has: `CamelCasePlugin` of the `Kysely` instance of a `Migrator` converts the names of the schema builder too, such as `camelPerson` to `camel_person` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/test/node/src/camel-case.test.ts#L225-L236)), but not those in `sql` text.
- Drizzle ORM, differs: a migration is a file of SQL with the names of the database, which `drizzle-kit generate` takes from the tables, such as from the keys of columns that `snakeCase` converts ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/casing.ts#L5-L12)).
- Prisma ORM, differs: a migration is a file of SQL with the names of the database, which `prisma migrate dev` takes from `@map` and `@@map` of the models ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/database-mapping.mdx#L16-L20)).

## Definitions reapplied from SQL files

A new migration changes the definition of a function, a trigger, or a view, such as with `replaceFunction`, `replaceView`, or a SQL step, rather than an edit of a file of the definition.

- rake-db, has: its recurrent migrations, the SQL files of a directory, such as of functions and triggers, run in parallel after the commands `up` and `redo` of its command line ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#L299-L310), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/config/config.public.ts#L57-L61), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/config/config.public.ts#L120-L124)).
  Its `migrate` and `redo` called from code do not run them, and `runRecurrentMigrations` does ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/rake-db.lib.ts#L26-L45)).
- Drizzle ORM, same: a migration is a file of SQL, and `migrate` applies the migrations whose names have no row, so editing an applied migration does not run it again on that database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.utils.ts#L20-L30)).
- Kysely, same: its `Migrator` runs the `up` of the migrations that have not run ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L604-L611)).
- Prisma ORM, same: with the preview feature `views`, `db pull` writes the query of each view into a `.sql` file of `prisma/views` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/views.mdx#L219-L223)), which migrating does not apply, and Prisma Migrate generates no SQL of views, so a new migration must contain the SQL of a changed view by hand ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/views.mdx#L112-L116)).
- node-pg-migrate, same: a SQL file is a migration, and the runner applies the migrations that have not run ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/runner.ts#L356-L359)).

## Commands around migrating

The application creates, drops, and resets its databases, and runs its own code around `migrate`.

- rake-db, has: commands that create, drop, or reset a database ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#create-and-drop-a-database)), `rebase` and `change-ids` of migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-commands.md#rebase)), and callbacks before and after migrating ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#before-and-after-callbacks)).
