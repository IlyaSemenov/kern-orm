# Migration helpers of other objects

Helpers that build steps with their rollback for kinds of objects that kern-migrations changes only with SQL steps.
Some of the operations cited below build no rollback.

## Schemas

Creating, renaming, and dropping PostgreSQL schemas, as `createSchema`, `renameSchema`, and `dropSchema` of rake-db ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#createschema-dropschema)) and of node-pg-migrate ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/schemas.md)) do.

## Triggers

Creating, renaming, and dropping triggers, as `createTrigger`, `renameTrigger`, and `dropTrigger` of node-pg-migrate do ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/triggers.md)).

## Materialized views

Creating and dropping materialized views, and refreshing them, as `createMaterializedView`, `dropMaterializedView`, and `refreshMaterializedView` of rake-db ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#creatematerializedview-dropmaterializedview-refreshmaterializedview)) and of node-pg-migrate ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/mViews.md)) do.
Repeating a refresh on rollback cannot recover the previous contents of the materialized view.

## Domains

Creating, changing, and dropping domains.
rake-db creates and drops them with `createDomain` and `dropDomain` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#createdomain-dropdomain)).
node-pg-migrate also changes them with `alterDomain` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/domains.md)), which builds no rollback.

## Composite types

Creating composite types, changing their attributes, and dropping them, as `createType`, `addTypeAttribute`, and `dropType` of node-pg-migrate do ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/types.md)).

## Roles

Creating, changing, renaming, and dropping roles, as `createRole`, `changeRole`, `renameRole`, and `dropRole` of rake-db ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#createrole-droprole)) and `createRole`, `alterRole`, `renameRole`, and `dropRole` of node-pg-migrate ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/roles.md)) do; `alterRole` builds no rollback.

## Privileges

Granting and revoking privileges, as `grant` and `revoke` of rake-db ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#grant-revoke)) and `grantOnTables`, `revokeOnTables`, `grantOnSchemas`, and `revokeOnSchemas` of node-pg-migrate ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/grants.md)) do.

## Row-level security

Enabling row-level security on a table and creating its policies.
rake-db enables it with `enableRls` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#enablerls-disablerls-forcerls-noforcerls)) and creates policies with `createPolicy` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-writing.md#createpolicy-droppolicy-changepolicy)).
node-pg-migrate creates policies with `createPolicy` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/policies.md)) and enables row-level security with `alterTable` and `levelSecurity` ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/migrations/tables.md)), which builds no rollback.
