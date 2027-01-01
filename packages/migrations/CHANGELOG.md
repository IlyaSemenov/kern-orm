# kern-migrations

## 1.4.0

### Minor Changes

- 0b8db4d: Add `renameConstraint` and `renameIndex`, which rename a constraint of a table and an index, and rename them back on rollback.
- 872e2f4: Add the `renamePrefixed` option of `renameTable`, which also renames the constraints, indexes, sequences, and extended statistics whose names start with the name of the table and `_`.

## 1.3.0

### Minor Changes

- cf74e0b: Allow `up: null` for migration steps that run only on rollback.

## 1.2.0

### Minor Changes

- 8ac9cc9: Add `new <name> --from-dump <file>` to `runMigrationCli()`, which creates a migration from the output of `pg_dump --schema-only`.
- 7a7eedf: Reject unknown options of migration helpers, such as `uniqe` instead of `unique` in `createIndex`.
  If a released migration fails to load, keep the SQL that it ran: remove the misspelled option rather than correct it, and change the schema in a new migration.
- 0ee7d1f: Reject unknown options, and require `searchPath` to be an array of schema names.

### Patch Changes

- 1a6dd14: Fix the unclear error when passing an object of migrations directly to `migrate` or another function that expects a migration history.

## 1.1.0

### Minor Changes

- 5265aca: Allow `migrate`, `rollback`, and `redo` in a test transaction or a test fixture at `repeatable read` or `serializable`.

## 1.0.0

### Major Changes

- 20f920a: The public API is stable as of 1.0: breaking changes require a new major version.

### Patch Changes

- Updated dependencies: kern-db@1.0.0

## 0.22.0

### Minor Changes

- b2fd44f: Require `down` in every step of a migration, or `irreversible: true` for a step that cannot be undone.
- dfdfc32: Allow multiple `outsideTransaction` steps in a migration and in `combineSteps`, including multiple `createIndex` calls with `concurrently: true`.

### Patch Changes

- Updated dependencies: kern-db@0.27.0

## 0.21.0

### Minor Changes

- b150afa: Hide the members `strings` and `values` of a `SqlFragment`.
- 16a9a56: Add the `with` option to `createIndex` and `dropIndex` to specify index storage parameters, such as `with: "fastupdate = off"` for a GIN index.
- 4ad5fec: Reject names of schemas longer than 63 bytes in UTF-8 in the `searchPath` option of `defineMigrations` when the migrations run.
- bcf7ddc: `rollback` and `redo` reject a migration that has a step without `down` instead of skipping the step, and `verifyMigrations` applies it without rolling it back; pass `down: null` for a step that has nothing to undo.
- f74fd9a: Add the `outsideTransaction` option to `verifyMigrations`, which also verifies the changes that steps make outside a transaction, such as `createIndex` with `concurrently`.

### Patch Changes

- 256a581: Fix TypeScript errors when emitting the declarations of a module that imports only `kern-migrations/testing` or `kern-migrations/cli`.
- c90321f: Fix `instanceof` being false for errors of another copy of the package in the application, such as `NotFoundError` or `MigrationError`.
- f74fd9a: Fix `verifyMigrations` rejecting a correct rollback of a migration that changes a setting such as `TimeZone`.
- Updated dependencies: kern-db@0.26.0

## 0.20.2

### Patch Changes

- Updated dependencies: kern-db@0.25.0

## 0.20.1

### Patch Changes

- Updated dependencies: kern-db@0.24.0

## 0.20.0

### Minor Changes

- 3942d91: Add `adopt.require` to `adoptOrCreate`, so that a query or a function can reject an existing schema, such as when the previous migrator has not applied its last migration.

## 0.19.0

### Minor Changes

- 06fe7e9: Add `adoptOrCreate`, which builds the schema on new databases and adopts the schema that another migrator built on existing ones.
- 2a505ba: Add `describeStructure` and `checkStructure`, which compare the structure of a database, such as production, with the structure that the migrations build on another database.

## 0.18.1

### Patch Changes

- Updated dependencies: kern-db@0.23.0

## 0.18.0

### Minor Changes

- 4db43db: Export `sqlText`, `sql`, `joinSql`, `identifier`, `literal`, and `unsafeSql`, so that a migration builds the SQL of helpers with imports from `kern-migrations` alone.

## 0.17.0

### Minor Changes

- c09654e: Add `initialDefault` to the columns of `addColumn`, `dropColumn`, `addColumns`, `dropColumns`, and `alterTable`: it fills the column for existing rows without keeping a default.
- 4db5374: Accept SQL fragments without parameters, like `literal(name)`, wherever migration helpers take SQL.

## 0.16.0

### Minor Changes

- 1848c18: Add `readTriggerModes` to read the modes of the triggers of a table, such as in application code that changes them with `buildTriggerModesSql`.
- cffce97: Rename the exported options type of `buildTriggerModesSql` from `TriggerModesSqlOptions` to `TriggerModesOptions`.

## 0.15.0

### Minor Changes

- 7d11fad: Add `defineTrigger`, `createTrigger`, and `dropTrigger` to create and drop triggers, `changeTriggerModes` to enable and disable triggers in a migration, and `buildTriggerModesSql` to build the statement that enables and disables them in application code.

## 0.14.0

### Minor Changes

- 0f32ef1: Type the template of `database.script()` to take only SQL fragments.

### Patch Changes

- b26cb71: Require `kern-db` ^0.22.0.
- Updated dependencies: kern-db@0.22.0

## 0.13.0

### Minor Changes

- 4139de7: Replace `quoteIdentifier` and `quoteLiteral` with the `script` tag and the `identifier` and `literal` fragments from `kern-db`.

### Patch Changes

- Updated dependencies: kern-db@0.21.0

## 0.12.1

### Patch Changes

- Updated dependencies: kern-db@0.20.0

## 0.12.0

### Minor Changes

- 2c6aef7: Add `getTargetDatabase`, which returns the database of a target of migrations, so that a package can run statements of its own on it.

### Patch Changes

- 920f2ef: Fix migrations misidentifying a driver with a `$database` member as a `Db`.

## 0.11.0

### Minor Changes

- ce11b17: Add `defineFunction(name, parameters, definition)`, whose definition a migration exports for a later migration to import; `createFunction(definition)`, `dropFunction(definition)`, and `replaceFunction(from, to)` take definitions instead of the name, the parameters, and the SQL.
- 8772f5a: Add `recreateFunction(from, to)`, a pair of steps that drop a function and create it again from a new definition, such as with a new parameter, keeping its owner and the privileges on it.
- 98b4d39: Add `defineView(name, query, options)`, whose definition a migration exports for a later migration to import; `createView(definition)`, `dropView(definition)`, and `replaceView(from, to, { rollback })` take definitions instead of the name, the query, and the options of the view.

### Patch Changes

- Updated dependencies: kern-db@0.19.0

## 0.10.1

### Patch Changes

- Updated dependencies: kern-db@0.18.0

## 0.10.0

### Minor Changes

- 536d8bf: Add the `baseline` option of `defineMigrations`, which replaces the first migrations of a long history with one migration.

## 0.9.0

### Minor Changes

- 80be802: Add the migration helpers `addColumns()`, `dropColumns()`, `addConstraints()`, and `dropConstraints()`, which add or drop several columns or constraints of a table in one `ALTER TABLE`.
- 3515eb7: Add `changeColumns` to `alterTable`, which changes columns together with dropping and adding columns and constraints in one `ALTER TABLE`.
- 4c89b7f: Add the migration helper `alterTable()`, which drops and adds columns and constraints of a table in one `ALTER TABLE`.
- b702738: Add `changeColumns`, which changes several columns of a table in one `ALTER TABLE`.

### Patch Changes

- a12c6cc: Fix `createTable` and `createIndex` failing, and `changeColumn` skipping the changes after a `type` or `using`, when SQL given to them ends with a line comment before more SQL.

## 0.8.8

### Patch Changes

- Updated dependencies: kern-db@0.17.0

## 0.8.7

### Patch Changes

- Updated dependencies: kern-db@0.16.0

## 0.8.6

### Patch Changes

- Updated dependencies: kern-db@0.15.0

## 0.8.5

### Patch Changes

- Updated dependencies: kern-db@0.14.0

## 0.8.4

### Patch Changes

- Updated dependencies: kern-db@0.13.0

## 0.8.3

### Patch Changes

- Updated dependencies: kern-db@0.12.0

## 0.8.2

### Patch Changes

- Updated dependencies: kern-db@0.11.0

## 0.8.1

### Patch Changes

- Updated dependencies: kern-db@0.10.0

## 0.8.0

### Minor Changes

- 17c83d4: Add the `createFunction`, `dropFunction`, and `replaceFunction` migration helpers.

## 0.7.2

### Patch Changes

- Updated dependencies: kern-db@0.9.0

## 0.7.1

### Patch Changes

- Updated dependencies: kern-db@0.8.0

## 0.7.0

### Minor Changes

- 23f896d: Add the `createView`, `dropView`, and `replaceView` migration helpers.

### Patch Changes

- 0e48850: Fix migrations using a temporary table instead of the table with the same name in the target schema.

## 0.6.1

### Patch Changes

- Updated dependencies: kern-db@0.7.0

## 0.6.0

### Minor Changes

- 14cab7a: Add `createSingletonIndex` and `dropSingletonIndex`, which create and drop a unique index of `(true)` that keeps a table to at most one row.
- e7c4ba4: Add `singleton` to `createTable` and `dropTable`, which creates the table with its singleton index.

## 0.5.0

### Minor Changes

- ebcb27d: Add the migration helpers `createEnum(name, values)` and `dropEnum(name, values)`, which create and drop an enum type.

## 0.4.3

### Patch Changes

- Updated dependencies: kern-db@0.6.0

## 0.4.2

### Patch Changes

- Updated dependencies: kern-db@0.5.0

## 0.4.1

### Patch Changes

- 852a243: Validate the `schemaName` and `count` options before any query.
- Updated dependencies: kern-db@0.4.0

## 0.4.0

### Minor Changes

- 9deee7b: Reject a target that is not a `Db`, a database, or a driver with a `TypeError`, and add `isMigrationTarget`.

### Patch Changes

- Updated dependencies: kern-db@0.3.0

## 0.3.0

### Minor Changes

- 9bec4f3: Accept a driver of kern-db as the target of `migrate`, `rollback`, `redo`, `getMigrationStatus`, `runMigrationCli`, and `verifyMigrations`, without joining the transactions of the databases of the application or closing the driver.
- f833508: Add the migration helpers `createSequence`, `dropSequence`, `renameSequence`, and `changeSequence`.

### Patch Changes

- Updated dependencies: kern-db@0.2.0

## 0.2.0

### Minor Changes

- cb2e453: `migrate`, `rollback`, and `redo` reject in a transaction at `repeatable read` or `serializable` when they have migrations to run.
- 88ca2bf: `defineMigrations` accepts migrations directly, beside the loaders of their modules.

### Patch Changes

- 9ba1c07: Fix `migrate` failing with a duplicate key of `pg_namespace` when histories with different `tableName` create the same missing schema at once.
- 9be8828: Fix `migrate` failing on an extension of `createExtension` that another process has just created.

## 0.1.0

### Minor Changes

- 34e8302: Release `kern-migrations`, which replaces `@kern-orm/migrations`.
- 40ea523: Add `concurrently` to `createIndex` and `dropIndex`, which build and drop the index with `CREATE INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY` when migrations run outside a transaction.
- eb6a163: Give the functions of migration steps `execute`, which runs a statement and returns its values as text.
- 34e8302: Require `kern-db` instead of `kern-orm`, and accept its databases as migration targets.
- 978666b: Add `outsideTransaction` to migration steps: changes, such as `CREATE INDEX CONCURRENTLY`, that `migrate`, `rollback`, and `redo` run outside a transaction when they are called outside one.
