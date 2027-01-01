# Helpers of database objects

## Helpers of common objects

Helpers build the changes of tables, columns, constraints, indexes, sequences, enum types, views, and functions with their rollback, and a drop helper takes the definition of what it drops, from which rolling back creates it again.

- rake-db, lacks: the methods of `db` in `change`, such as `createTable`, `changeTable`, `addIndex`, `createEnum`, and `createView`, roll back, and a drop method creates the object again on rollback from the definition that it takes ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L117-L123)), but none changes a sequence or a function ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md)).
- node-pg-migrate, lacks: the operations of `pgm` change all of these objects, and a migration without `down` rolls back some of them, such as `createTable`, `addColumns`, and `renameColumn`, but not others, such as `dropTable`, `alterColumn`, and `addTypeValue` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/index.md#L52-L58), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/dropTable.ts#L11-L23), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/types/addTypeValue.ts#L17-L35)), which require a `down` written by hand.
- Kysely, lacks: its schema builder builds the changes of tables, columns, constraints, indexes, enum types, and views, but not of sequences and functions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)), and a migration has a `down` written by hand ([docs](https://github.com/kysely-org/kysely/blob/v0.29.8/site/docs/migrations.mdx#L24-L28)).
- Drizzle ORM, differs: `drizzle-kit generate` writes a migration without a rollback from the declarations of tables, enum types, views, and sequences, and a schema declares no functions ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)).
- Prisma ORM, differs: `prisma migrate dev` writes a migration without a rollback from the models, with their columns, keys, unique constraints, indexes, and enum types, but not check constraints ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/database-features.mdx#L20-L34)), views, or functions ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)), and sequences only as `SERIAL` columns of `autoincrement()` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L586-L591)).
  It writes a renamed column as a drop and an add, which a migration edited by hand renames instead ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L30-L36)).

## IF EXISTS and IF NOT EXISTS options of helpers

Helpers have no option of `IF EXISTS` or `IF NOT EXISTS`, which a SQL step writes.

- Kysely, has: its builders of tables and other objects have the methods `ifNotExists()` and `ifExists()` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/create-table-builder.ts)).
- rake-db, has: `createTable` takes `createIfNotExists` and `dropIfExists` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.ts#L74-L79)), and `addEnumValues` takes `ifNotExists` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.ts#L1040-L1066)).
- node-pg-migrate, has: the operations that create, such as `createIndex`, take `ifNotExists`, and those that drop take `ifExists` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/indexes/createIndex.ts)).
- Drizzle ORM, same: Drizzle Kit writes `CREATE SCHEMA` without `IF NOT EXISTS` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L22-L24)), which a migration edited by hand adds.
- Prisma ORM, same: `IF NOT EXISTS` and `IF EXISTS` go into a migration edited by hand ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L63-L69)).

## Several changes in one ALTER TABLE

`alterTable` drops, changes, and adds columns, and drops and adds constraints, in one `ALTER TABLE`.

- Prisma ORM, same: Prisma Migrate joins the changes of the columns and the primary key of a table in one `ALTER TABLE` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L244-L337)).
- rake-db, same: `changeTable` changes columns and constraints in one `ALTER TABLE`, and renames them in statements of their own ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/change-table.ts)).
- Kysely, differs: its builder of `ALTER TABLE` chains the changes of columns in one statement, and builds each change of a constraint as a statement of its own ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts)).
- node-pg-migrate, differs: `addColumns` adds several columns in one `ALTER TABLE`, and each other operation builds a statement of its own ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/addColumns.ts)).
- Drizzle ORM, lacks: Drizzle Kit writes an `ALTER TABLE` for each change of a column or a constraint ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L309-L319)).

## Column type changes that roll back

`changeColumn` takes the type of a column before and after the change, each with its `using` expression, and converts the values back on rollback.

- rake-db, same: `t.change` takes the type before and after the change, with `usingUp` and `usingDown` ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/change-table.ts)).
- Kysely, differs: `alterColumn` with `setDataType` changes the type, and the `down` written by hand changes it back ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts)).
- node-pg-migrate, differs: `alterColumn` takes the new type with its `using`, and the `down` written by hand changes it back ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/alterColumn.ts)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, lacks: a conversion of values goes into a migration edited by hand ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L63-L69)), and its migrations have no rollback.

## Renames that roll back

`renameTable`, `renameColumn`, and the other rename helpers rename back on rollback.

- rake-db, same: `renameTable` and `renameColumn` rename back on rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md)).
- node-pg-migrate, same: `renameColumn` and the other rename operations rename back when a migration has no `down` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/renameColumn.ts)).
- Kysely, differs: `renameTo` and `renameColumn` of its builder rename, and the `down` written by hand renames back ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, lacks: Prisma Migrate writes a renamed column as a drop and an add, which a migration edited by hand renames instead ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/customizing-migrations.mdx#L30-L36)), and its migrations have no rollback.

## Names of constraints and indexes of a renamed table

`renameTable` with `renamePrefixed` also renames the constraints, indexes, sequences, and extended statistics whose names start with the name of the table and `_`, and rolling back renames them back.

- rake-db, lacks: `renameTable` runs `ALTER TABLE … RENAME TO` alone, and `renameConstraint` and `renameIndex` rename one object each, with a rollback ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/migration.ts#L2089-L2152)).
- node-pg-migrate, lacks: `renameTable` runs `ALTER TABLE … RENAME TO` alone ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/renameTable.ts)), and `renameConstraint` and `renameIndex` rename one object each, with a rollback ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/renameConstraint.ts), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/indexes/renameIndex.ts)).
- Kysely, lacks: `renameTo` of its builder renames the table alone, and `renameConstraint` renames one constraint ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts#L78-L85), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts#L309-L319)).
- Drizzle ORM, differs: `drizzle-kit generate` keeps the names that it generated for the unique constraints, foreign keys, primary key, and indexes of a renamed table ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/diff.ts#L196-L201), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/utils.ts#L116-L165)), and writes a rename of a constraint or an index whose name the schema gives and changes, once the user confirms that it is a rename.
- Prisma ORM, lacks: Prisma Migrate pairs the tables of the schema and of the database by name ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/sql_schema_differ/differ_database.rs#L94-L135)), so it writes a renamed table as a drop and a create.
  A migration edited by hand can rename the table, its constraints, and its indexes instead.

## Drops that roll back

A drop helper takes the definition of what it drops, from which rolling back creates it again without its data.

- rake-db, same: a drop method takes the definition of what it drops and creates it again on rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L117-L123)).
- Kysely, differs: its schema builder drops objects, and the `down` written by hand creates them again ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)).
- node-pg-migrate, differs: `dropTable` and the other drop operations have no reverse, so the `down` written by hand creates the object again ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/dropTable.ts)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, lacks: its migrations have no rollback ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/generating-down-migrations.mdx)).

## Columns added with a value for existing rows

`addColumn` and `dropColumn` take `initialDefault`, with which adding the column, also on rollback of `dropColumn`, gives existing rows its value, and a second `ALTER TABLE` of the step drops the default.

- Kysely, differs: its builder of `ALTER TABLE` chains `addColumn` with `defaultTo` and `alterColumn` with `setDefault(null)` into one statement, `alter table … add column … default … not null, alter column … set default null` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-table-builder.ts#L422-L497), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/alter-column-builder.ts#L29-L36)), which keeps an explicit `NULL` default on a column of a domain with a default; `dropDefault` in the same statement fails, since PostgreSQL runs `DROP DEFAULT` before it adds columns; the `down` written by hand drops the column.
- Django, differs: `AddField` adds a column whose field has a default with `ALTER TABLE … ADD COLUMN … DEFAULT %s NOT NULL` and then drops the default with a second `ALTER TABLE … ALTER COLUMN … DROP DEFAULT` ([source](https://github.com/django/django/blob/6.0.10/django/db/backends/base/schema.py#L721-L790)); `preserve_default=False`, which `makemigrations` writes for a one-off default of a non-nullable field, only keeps the default out of the state of the model ([docs](https://github.com/django/django/blob/6.0.10/docs/ref/migration-operations.txt#L156-L168), [source](https://github.com/django/django/blob/6.0.10/django/db/migrations/operations/fields.py#L111-L123)), and the rollback of `RemoveField` adds the field as the state of the model declares it ([source](https://github.com/django/django/blob/6.0.10/django/db/migrations/operations/fields.py#L180-L184)).
- rake-db, differs: one `changeTable` adds the column with `.default()` and another changes the default to `null`, which writes `ALTER COLUMN … DROP DEFAULT`, so the change takes two `ALTER TABLE` statements, and both roll back ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/change-table.ts#L1479-L1489), [docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L366-L402)).
- node-pg-migrate, differs: `addColumns` takes only `ifNotExists` besides the column definitions, whose `default` stays on the column ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/addColumns.ts)); `alterColumn` with `default: null` drops the default in a second `ALTER TABLE` and has no reverse, so the migration needs a `down` written by hand ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/tables/alterColumn.ts#L54-L58)).
- Drizzle ORM, differs: `drizzle-kit generate` writes a `NOT NULL` column without a default as `ALTER TABLE … ADD COLUMN … NOT NULL;` with no prompt or option, which fails on a table with rows ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L253-L309)); a column declared with a default is added with it, and a second migration generated after the default is removed from the schema drops it with `ALTER COLUMN … DROP DEFAULT` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L426-L447)), and its migrations have no rollback.
- Prisma ORM, differs: for a required field without a default, `prisma migrate dev` stops with "Added the required column … without a default value. There are N rows in this table, it is not possible to execute this step." ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/sql_destructive_change_checker/unexecutable_step_check.rs#L38-L57)) and suggests `migrate dev --create-only` to write the migration for editing by hand ([source](https://github.com/prisma/prisma/blob/7.10.1/packages/migrate/src/utils/handleEvaluateDataloss.ts#L6-L33)); a field with a default is added with it, and a second migration generated after the default is removed from the model drops it with `ALTER COLUMN … DROP DEFAULT` ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L713-L725)), and its migrations have no rollback.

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

## Parameters of a function

`defineFunction` takes each parameter by its name as its type, or as an object of its type, mode, and default, and the rollback of `createFunction` drops the function by the parameters without their defaults, which `DROP FUNCTION` rejects.

- node-pg-migrate, same: `createFunction` takes each parameter as a string or as an object of `mode`, `name`, `type`, and `default`, and its reverse `dropFunction` removes `default` of an object ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/dropFunction.ts#L25-L33)).

## Replacing a function

`replaceFunction` takes the definition before and after the change, replaces it with `CREATE OR REPLACE FUNCTION`, and restores the previous definition on rollback.

- node-pg-migrate, fails: `createFunction` with `replace: true` builds `CREATE OR REPLACE FUNCTION` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/createFunction.ts#L82-L86)), and its reverse is `dropFunction` ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/createFunction.ts#L92)), so rolling back a migration that replaces a function drops it.
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Kysely, lacks: its schema builder has no builder of functions, so a migration replaces one with `sql` in `up` and `down` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)).
- Prisma ORM, lacks: Prisma Migrate does not change functions ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)), and its migrations have no rollback.
- rake-db, lacks: no method of `db` replaces a function, so a migration runs SQL with `db.query`, checking `up` for its rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L55-L80)).

## Privileges of a function kept across a change of its parameters

`recreateFunction` drops a function and creates it again with other parameters, and gives it back the owner and the privileges that the dropped function had, also on rollback.

- Drizzle ORM, lacks: a schema declares no functions ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)), so their SQL, with the owner and the grants, goes into a migration that `drizzle-kit generate --custom` creates.
- Kysely, lacks: its schema builder has no builder of functions ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)), so a migration runs their SQL, with the owner and the grants, with `sql`.
- Prisma ORM, lacks: Prisma Migrate does not change functions ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)), so their SQL, with the owner and the grants, goes into a migration edited by hand.
- rake-db, lacks: no method of `db` changes a function ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md)), so a migration runs their SQL, with the owner and the grants, with `db.query`.
- node-pg-migrate, lacks: `dropFunction` and `createFunction` drop a function and create a new one, which gets the default privileges instead of those of the dropped one ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/functions/index.ts)).

## Rollback of a replaced view

`replaceView` takes the definition of a view before and after the change, replaces its query, and restores the previous query on rollback.

- rake-db, fails: `createView` with `createOrReplace` builds `CREATE OR REPLACE VIEW`, and its rollback drops the view ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/create-view.ts#L40-L61)).
- node-pg-migrate, fails: `createView` with `replace` builds `CREATE OR REPLACE VIEW`, and its reverse is `dropView`, so rolling back a migration that replaces a view drops it ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/views/createView.ts#L47-L60)).
- Kysely, differs: `createView` with `orReplace()` replaces the query, and the `down` written by hand restores the previous one ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/create-view-builder.ts#L44-L64)).
- Drizzle ORM, lacks: its migrations have no rollback ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L41-L67)).
- Prisma ORM, lacks: Prisma Migrate does not change views ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/views.mdx#L112-L116)), and its migrations have no rollback.
