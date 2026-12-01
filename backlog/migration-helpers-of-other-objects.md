# Migration helpers of other objects

Helpers that build steps with their rollback for kinds of objects that kern-migrations changes only with SQL steps.

The other migrators of the matrix change such an object with a helper of rake-db or node-pg-migrate, some of which build no rollback, with the schema builder of Kysely, whose `down` is written by hand, or with a declaration from which Drizzle Kit or Prisma Migrate generates a migration without a rollback.
For a kind of object that a project has none of these for, a migration runs SQL written by hand: a migration of Drizzle Kit that `drizzle-kit generate --custom` creates empty ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/generate-common.ts#L89-L94)), a migration of Prisma ORM edited before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)), `sql` of Kysely ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L72-L80)), `db.query` of rake-db, which checks `up` for its rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L55-L80)), or `pgm.sql` of node-pg-migrate ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/misc.md#L3-L16)).
Drizzle Kit generates SQL only of the tables, schemas, enum types, views, materialized views, sequences, roles, and policies that a schema declares ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L833-L878)), Prisma Migrate builds a migration of a fixed set of steps ([source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/sql_migration.rs#L460-L516)), and the schema builder of Kysely has builders of tables, indexes, schemas, views, and types ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts)).

## Schemas

Creating, renaming, and dropping PostgreSQL schemas.

- rake-db: `createSchema`, `renameSchema`, and `dropSchema` roll back ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L873-L901)).
- node-pg-migrate: `createSchema` and `renameSchema` roll back ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/schemas.md)), and `dropSchema` builds no rollback ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/schemas/dropSchema.ts#L11-L23)).
- Kysely: `createSchema` and `dropSchema` of its schema builder, and no rename ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts#L164-L200)).
- Drizzle ORM: `drizzle-kit generate` creates, renames, and drops the schemas that `pgSchema` declares ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L23-L33)).
- Prisma ORM: `prisma migrate dev` creates each schema listed in `schemas` of the datasource with `CREATE SCHEMA IF NOT EXISTS` ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/multi-schema.mdx#L28-L40), [source](https://github.com/prisma/prisma-engines/blob/7.10.1/schema-engine/connectors/sql-schema-connector/src/flavour/postgres/renderer.rs#L393-L398)), and none of its steps renames or drops a schema.

## Triggers

Creating, renaming, and dropping triggers.

- node-pg-migrate: `createTrigger` and `renameTrigger` roll back, and `dropTrigger` builds no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/triggers.md)).
  Given only the name of a function, rolling back `createTrigger` drops only the trigger; given the definition of a function, `createTrigger` also creates the function, or replaces it with `replace`, and rolling back drops the function too ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/triggers/createTrigger.ts#L94-L117)).
- rake-db: none; run SQL with `db.query` in `change`, checking `up` for its rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md)).
- Kysely: none; run SQL with `sql`.
- Drizzle ORM: none; write SQL in a migration that `drizzle-kit generate --custom` creates.
- Prisma ORM: none; add SQL to a migration before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features.mdx#L9-L15)).

## Materialized views

Creating and dropping materialized views, and refreshing them.
Repeating a refresh on rollback cannot recover the previous contents of the materialized view.

- rake-db: `createMaterializedView` and `dropMaterializedView` roll back, and `refreshMaterializedView` refreshes the view again on rollback ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L1095-L1229), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/create-materialized-view.ts#L21-L42)).
- node-pg-migrate: `createMaterializedView`, `renameMaterializedView`, and `renameMaterializedViewColumn` roll back, `refreshMaterializedView` refreshes the view again on rollback ([source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/materializedViews/refreshMaterializedView.ts#L31)), and `dropMaterializedView` and `alterMaterializedView` build no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/mViews.md)).
- Kysely: `createView` and `dropView` with `materialized()`, and `refreshMaterializedView` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/create-view-builder.ts#L35-L42), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/drop-view-builder.ts#L17-L24), [source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts#L243-L261)).
- Drizzle ORM: `drizzle-kit generate` creates, renames, changes the storage options of, and drops the materialized views that `pgMaterializedView` declares, and drops and creates one whose query changes, but refreshes none ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L35-L113), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/diff.ts#L963-L983)).
- Prisma ORM: none; add SQL to a migration before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/data-model/views.mdx#L274-L280)).

## Domains

Creating, changing, and dropping domains.

- rake-db: `createDomain`, `dropDomain`, which creates the domain again from its definition on rollback, and `renameDomain` roll back, and nothing changes a domain ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L919-L967)).
- node-pg-migrate: `createDomain` and `renameDomain` roll back, and `alterDomain` and `dropDomain` build no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/domains.md), [source](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/src/operations/domains/alterDomain.ts)).
- Kysely: none; create and change a domain with `sql`, and drop one with `dropType` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts#L325-L355)).
- Drizzle ORM: none; write SQL in a migration that `drizzle-kit generate --custom` creates.
- Prisma ORM: none; add SQL to a migration before it applies.

## Composite types

Creating composite types, changing their attributes, and dropping them.

- node-pg-migrate: `createType` with an object of attributes, `addTypeAttribute`, and `renameTypeAttribute` roll back, and `dropType`, `dropTypeAttribute`, and `setTypeAttribute` build no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/types.md#L3-L135)).
- rake-db: `renameType` renames a type of any kind ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L837-L860)); create, change, and drop a composite type with `db.query`, checking `up` for its rollback.
- Kysely: `createType` builds only enum types ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/operation-node/create-type-node.ts#L11-L15)) and `dropType` drops a type of any kind ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/schema/schema-module.ts#L325-L355)); create and change a composite type with `sql`.
- Drizzle ORM: none; write SQL in a migration that `drizzle-kit generate --custom` creates.
- Prisma ORM: none; the composite types of a Prisma schema are only for MongoDB ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-client/special-fields-and-types/composite-types.mdx#L9-L11)); add SQL to a migration before it applies.

## Roles

Creating, changing, renaming, and dropping roles.

- rake-db: `createRole`, `dropRole`, which creates the role again from its options on rollback, `renameRole`, and `changeRole` roll back ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L1231-L1264), [docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L1369-L1408)); rolling back `changeRole` restores the options of its `from` and resets the other options that it changed to their defaults ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/role.ts#L103-L127)).
  `createRole` creates a role only when none exists, and rolling it back drops the role even if it existed before ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/rake-db/src/migration/role.ts#L40-L90)).
- node-pg-migrate: `createRole` and `renameRole` roll back, and `alterRole` and `dropRole` build no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/roles.md)).
- Drizzle ORM: `drizzle-kit generate` creates, changes, renames, and drops the roles that `pgRole` declares ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L848-L951)), whose only options are `createDb`, `createRole`, and `inherit` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/roles.ts#L3-L7)).
- Kysely: none; run SQL with `sql`.
- Prisma ORM: none; add SQL to a migration before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/database-features.mdx#L86)).

## Privileges

Granting and revoking privileges.

- rake-db: `grant` and `revoke` of privileges on tables, sequences, routines, types, domains, schemas, and databases, and on all tables, sequences, or routines of a schema, roll back by the opposite statement, and `changeDefaultPrivileges` changes the privileges of objects created later ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L1410-L1607)).
- node-pg-migrate: `grantOnTables`, `grantOnSchemas`, and `grantRoles` roll back by the opposite statement, `revokeOnTables`, `revokeOnSchemas`, and `revokeRoles` build no rollback, and nothing grants privileges on other objects ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/grants.md)).
- Kysely: none; run SQL with `sql`.
- Drizzle ORM: none; write SQL in a migration that `drizzle-kit generate --custom` creates.
- Prisma ORM: none; add SQL to a migration before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/reference/database-features.mdx#L86)).

## Row-level security

Enabling row-level security on a table and creating its policies.

- rake-db: `enableRls` and `forceRls`, their opposites, and `createPolicy`, `dropPolicy`, and `changePolicy` roll back ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#L1266-L1367)).
- node-pg-migrate: `createPolicy` and `renamePolicy` roll back, `alterPolicy` and `dropPolicy` build no rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/policies.md)), and `alterTable` with `levelSecurity` enables row-level security without a rollback ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/tables.md#L74-L93)).
- Drizzle ORM: `drizzle-kit generate` creates, changes, renames, and drops the policies that `pgPolicy` declares, and enables row-level security on a declared table that has policies or that `pgTable.withRLS` declares ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L979-L1056), [source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/drizzle.ts#L325-L329)), but not on a table outside the schema that a policy links with `link` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/diff.ts#L756-L775)).
- Kysely: none; run SQL with `sql`.
- Prisma ORM: none; `prisma db pull` reports row-level security as a feature that it does not support; add its SQL to a migration before it applies ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-schema/introspection.mdx#L353-L380)).
