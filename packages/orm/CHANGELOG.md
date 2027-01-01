# kern-orm

## 1.5.0

### Minor Changes

- 001fb3f: Add computed columns: the `computed` option of `declareTable` defines columns by SQL expressions, which queries select, filter, sort, and group by their keys.
- 884243d: Support partial unique indexes that leave out `NULL`, declared in `declareTable` as `unique: [{ columns: ["formId", "userId"], where: { userId: notNull } }]`, in `onConflict`, `upsert`, and `findSchemaMismatches`.
- 001fb3f: Let `select` take `"*"` at any place among column keys, as in `select("*", "kind")`.
- 26498ff: Support unique indexes that leave out the deleted records of a table with soft delete, declared in `declareTable` as `unique: [{ columns: ["email"], where: { deletedAt: null } }]`, in `findBy`, `upsert`, `onConflict`, relations `one`, and `findSchemaMismatches`.

## 1.4.0

### Minor Changes

- 4ee6935: Add `cast(value, type)`, which converts an expression to another PostgreSQL type, such as `cast(field.config.getText("limit"), t.integer).gt(3)`.
- 7cad61a: Add `set(path, value)` and `remove(path)` to `jsonb` expressions, which change one property of a value, such as `config: field.config.set(["settings", "limit"], 5)` in an update.
- 38968a6: Add `hasKey(key)`, `hasAnyKey(keys)`, and `hasAllKeys(keys)` to `jsonb` expressions, which test the keys of an object, and `containedIn(value)`, which tells whether another value contains it, such as `field.config.get("choices").containedIn(["Yes", "No"])`.

### Patch Changes

- 542fa33: Fix the type error of `isNull()` and `isNotNull()` on a result of arithmetic, such as `item.price.add(1).isNull()`.
- 3105a4b: Fix the type error of `param`, `sql`, and `caseWhen` with a JSON type of `transform` that stores values without keys, such as `t.jsonb.of<number>().transform(...)`.

## 1.3.0

### Minor Changes

- e0e7951: Add `onConflict(...columns).doSelect()` after `insert` and `insertMany` to return the existing record unchanged when a record with the same key exists.
  On PostgreSQL versions older than 19, it requires `postgresVersion` in `createDatabase()` and supports only `insert`.
- 142f61a: Add the type `RelatedQueryOf` for functions that take a query of any table and a callback that changes the query of its relation.
- 431abbf: Support `upsert({})` on PostgreSQL 17 and 18 when `postgresVersion` is set in `createDatabase()`.

### Patch Changes

- cf6cad6: Explain in grouping errors that a nested query that repeats an expression of `groupBy` requires PostgreSQL 19.
- Updated dependencies: kern-db@1.2.0

## 1.2.0

### Minor Changes

- 263e1f3: Add the `readOnly` and `deferrable` options of `db.$transaction()`, such as `db.$transaction(callback, { readOnly: true })` to prevent accidental writes when generating a report.

### Patch Changes

- Updated dependencies: kern-db@1.1.0

## 1.1.0

### Minor Changes

- da564ea: Add `relationNamesOf`, which lists the relations of the table of a query, and `RelationNameOf`, which types their names in functions that take queries of any table.

## 1.0.0

### Major Changes

- 20f920a: The public API is stable as of 1.0: breaking changes require a new major version.

### Patch Changes

- Updated dependencies: kern-db@1.0.0

## 0.53.0

### Minor Changes

- abd1c6f: Add `isForeignKeyViolation(error, constraint?)` to detect foreign key violations, including those caused by `ON DELETE RESTRICT`.

### Patch Changes

- b932bf5: Fix `findSchemaMismatches` reporting a missing foreign key of a required relation when a foreign key of more columns, such as `(project_id, status_id)` for a relation from `status_id`, already guarantees the related record.
- Updated dependencies: kern-db@0.27.0

## 0.52.0

### Minor Changes

- 8ead00f: Add `db.$afterCommit()` and `database.afterCommit()`, which run a callback after the current transaction commits.
- 164c37e: `after` and `before` take the values of selected fields, such as columns of joined tables.
- 481cc7e: Fix overly narrow result types of `sum`, `avg`, and `stringAgg` for columns narrowed with `of`.
- 7521707: Add the operator `between` of ordered types, such as `field.position.between(1, 10)`.
- e7a8155: Types tell apart helpers with different effects, so some assignments and choices between them no longer compile, such as `db.form.use(single ? firstForm : allForms)`; choose in a callback instead, as in `use(form => (single ? form.use(firstForm) : form.use(allForms)))`.
- b150afa: Hide the members `fields` and `presence` of a `SqlColumns`, and remove the type `SqlColumnsField`.
- 5fc4691: Add `cte()` to define the rows of a query once in `WITH` and read them in several places of a statement, with `materialized` as an option.
- f795e8d: Add the `composite` option of `defineType`, with which queries compare a column of a composite type with plain values, such as in `where`, `eq`, and `after`.
- 1807336: Declare a condition on a relation with the `where` option of `one`, `many`, and `through`, such as `one(message, { from: "id", to: "formId", where: { kind: "thanks" } })`.
- 4ed00ce: Fix TypeScript errors when emitting the declarations of a module that imports only `kern-db/builder` or `kern-orm/db/builder`.
- 2bfdd5e: Queries, updates, and deletes whose filter reduces to `FALSE`, such as `in([])`, skip the database as with `none()`, so they do not fire statement-level triggers.
- 0edab30: Look for an enum named without a schema, such as `t.enum("form_status", values)`, in the PostgreSQL schema of the `Db`, so that `param`, `caseWhen`, and pagination cursors work outside `search_path`; name the schema of an enum kept in another one, such as `"public.form_status"`.
- 21e133d: With `postgresJsConnection`, `sql.begin` now commits the remaining changes when you catch the rejection of a nested transaction that rolled back a failed statement; the connection of another client can allow the same by the new optional `openSavepoint` of `ExternalConnection`.
- b6b8879: Rename `findTableMismatches` of `kern-orm/testing` to `findSchemaMismatches`, its result type `TableMismatch` to `SchemaMismatch`, and the field `table` of a mismatch to `key`.
- b150afa: Hide the members `strings` and `values` of a `SqlFragment`.
- 4ad5fec: Add `checkIdentifierLength` to `kern-orm/db/builder`, which rejects a name longer than 63 bytes in UTF-8.
- 31f8fad: Take an empty array in `insertMany`, which resolves to `0`, or to `[]` with selected fields, without querying the database.
- b2f4278: Move the TypeScript types that only emitted declarations name, such as `InitialQueryState`, from the root to `kern-orm/internal`, whose types may change in any minor version.
- b150afa: Recognize a SQL fragment with `isSqlFragment(value)` of `kern-db/builder` instead of `value instanceof SqlFragment`; `SqlFragment` is exported only as a type.
- 812aa56: Add `join()` and `leftJoin()` to queries, which let you select, filter, sort, and group by the columns of other tables through `$joined`.
- 8a37ed8: Add operators typed by the shape of JSON values: `get`, `getText`, and `isJsonNull` of `json` and `jsonb`, and `contains` of `jsonb`.
- 69309b2: `join` and `leftJoin` take a callback whose query can read the current row, as `LATERAL`, such as to join the latest submissions of each form.
- b2f4278: Add the types `ListQueryState`, `RecordListQueryState`, and `TransformedQueryOf` for functions that take any query of a list, such as pagination.
- 4ad5fec: Reject names of tables, views, columns, sequences, and PostgreSQL schemas longer than 63 bytes in UTF-8.
- 4ad5fec: Reject names of schemas longer than 63 bytes in UTF-8 in the `searchPath` option of transactions and sessions.
- 9fac39a: Query and mutation `map` callbacks receive the row index and the array of rows, just like `Array.map` callbacks.
- e5948a5: Require postgres.js 4.4.0 or later.
- 4f83002: Fix `null` in object conditions and `matches` also matching a composite value whose fields are all `NULL`; `isNull()` still matches such a value.
- 372aa23: Remove the type-only properties `types` of queries and column types, `transformed` of queries returned by `transform`, and `hasKey` of `columnsOf` results.
  Use `ResultOf<typeof query>` for the type of a row or value.
- d4866d9: Add `from(query)`, which lets you filter, sort, group, and aggregate the rows of a query, and join them with `join()` and `leftJoin()`.
- f9ec07a: Rename the type `SelectQueryKind` to `QueryBinding`.
- a6723b3: Add the `schemaName` option of `declareTable`, `declareView`, and `declareSequence`, so that one query can use tables of several PostgreSQL schemas.
- f6bf494: Add soft delete: with the `softDelete` option of `declareTable`, `delete` marks the records as deleted, and queries leave them out.
  Use `onlyDeleted` to choose only the deleted records, or `includeDeleted` to add them to the others; `delete({ hard: true })` deletes the rows of the chosen records from the database.
- 605e75d: `orderBy` takes the keys of selected fields.
- 90cd7d7: Rename `withSortKeyValues` to `withSortKeyText`, `RowWithSortKeyValues` to `RowWithSortKeyText`, its field `sortKeyValues` to `sortKeyText`, and `createKeysetAnchor` to `toSortKeyValues`.
- 36bc584: Make the `SqlQuery` constructor private. Use `startSqlQuery` to create a query.
- 3626eee: Add the operators `contains`, `startsWith`, and `endsWith` of text, which escape the wildcards of `LIKE`, and `icontains`, `istartsWith`, and `iendsWith`, which also ignore case.
- df8b484: Combine records with different fields and nested records in one `unionAll()`, such as a feed of messages and events that `fixed()` tells apart.
- 2d9c59a: Add `unionAll()` to filter, sort, and paginate the combined rows of several queries.
- 1c2b8b5: Reject unknown keys, such as a misspelled `required`, both in types and at runtime, in `one`, `many` and its `through`, `declareTable`, `declareView`, and `declareSequence`.
- 9193630: Remove `createStatement` and `compare`: write a statement as `{ text, parameters }`, and a comparison in a custom operator with `sql` and `param(self, value)`.
  Import `toDriverError` and `DriverErrorFields` from `kern-orm/db`, and `isType` from `kern-orm/db/builder`.
- a77e172: On PostgreSQL 19, `upsert({})` keeps an existing record unchanged or inserts a missing one with its defaults.

### Patch Changes

- 343a18f: Fix `after` and `before` skipping records when the query sorts by a nullable column of a composite type without `isNull()` or `isNotNull()` before it.
- 77e1783: Fix aggregates and `exists` failing or reading wrong groups or pages when a query groups or sorts by selected expressions, such as a count of related records or `random()` under several keys.
- 256a581: Fix TypeScript errors when emitting the declarations of a module that imports only the entry point of a driver or of tests, such as `kern-db/postgres-js` or `kern-orm/testing`.
- 8ffa0d0: Fix error TS4058 in a module that exports a generic function returning an aggregate of a callback, such as `from(table).max(row => row.position)`.
- 7c7239d: Fix error TS4058 in a module that exports a generic function returning a method of an operator of its type parameter.
- c90321f: Fix `instanceof` being false for errors of another copy of the package in the application, such as `NotFoundError` or `MigrationError`.
- 5a23857: Fix `orderBy`, `groupBy`, and `distinctOn` taking the wrong field when a query selects the same expression, such as `random()`, under several keys.
- 98894ea: Fix `one` rejecting a conditional choice between `required: true` and `required: false`, and inferring `required` as `false` when one branch sets it to `true` and the other omits it.
- 96c9aa1: Fix `none()` dropping an aggregate row when `unsafeSql` contains the aggregate or a nested SQL fragment aggregates an outer column, such as `count(name)`.
- 6030935: Shorten the emitted declarations of tables and types, which name the operators of built-in types instead of listing them.
- e5948a5: Set `unsent` of `ConnectionError` when postgres.js refuses the authentication method of the server by `require_auth`.
- 8707b2b: Fix `sum` rejecting a fractional result when adding averages of `smallint` or `integer` values, as in `db.field.groupBy("formId").sum(field => avg(field.position))`.
- e8752cf: Fix types accepting a value that fits only one of the tables, columns, or expressions chosen by a condition, such as `matches({ value: flag ? form.name : form.published }, { value: "false" })`.
- Updated dependencies: kern-db@0.26.0

## 0.51.0

### Minor Changes

- 48af6b2: Add `isTransactionControl` to `kern-orm/db/builder` to recognize a statement of SQL text that begins or ends a transaction or works with a savepoint.

### Patch Changes

- Updated dependencies: kern-db@0.25.0

## 0.50.0

### Minor Changes

- 2c0d38d: Add `$through` to the callbacks of relation queries to select, filter, and sort by the columns of the join table.
- 0893116: Add `through` to `many` to relate records through another table, such as the join table of a many-to-many relation.
- 0893116: List the valid column keys in the type errors of invalid relation keys, and replace the exported type `RelationKeys` with `ManyRelationKeys`.
- 411054e: Add `log: true` to a database to print its statements to the console with their parameters and duration, and `onStatement` to pass them to a logger of your own.
- 1b0939b: Add `wrapTestWithCommits` and `getCommitTestDriver` to `createTestHelpers` to test what concurrent transactions do to each other: each test declared with `wrapTestWithCommits` runs in a new copy of a prepared database, where its transactions commit on connections of their own.
- d5bd27a: Add `startTemporaryPostgres` to `kern-orm/testing` to run tests on a temporary PostgreSQL server, without a configured test database.

### Patch Changes

- 965965b: Fix a race that could let a transaction in a session commit without an unawaited statement that failed with `ConnectionError`.
- Updated dependencies: kern-db@0.24.0

## 0.49.0

### Minor Changes

- 950a34e: Add the `left`, `right`, and `substr` operators to extract parts of text.

## 0.48.0

### Minor Changes

- 2318d32: Allow `pluck` and `get` in `defineHelper` callbacks.

## 0.47.0

### Minor Changes

- e30bc13: Add `isNotNull()` to expressions for SQL `IS NOT NULL`, as in `db.field.where(field => field.hint.isNotNull())`.

## 0.46.0

### Minor Changes

- 9065bfd: Mix column keys, objects with sort directions, and callbacks in one `orderBy` call, such as `db.field.orderBy(field => field.form.get("name"), "position")`.

## 0.45.0

### Minor Changes

- a560ea2: Read the PostgreSQL text of sort columns alongside mapped rows with `withSortKeyValues`, pass it back to `after` or `before` with `createKeysetAnchor`, and check the input of a list helper with `requireOrderedRows`.

### Patch Changes

- 7478af5: Speed up decoding lists of single-column records on Node.js, including queries with `map`.

## 0.44.0

### Minor Changes

- 26ee2cc: Allow the aggregate methods and `exists` after `map`, such as to count the rows of a query that a helper with `map` defines.
- e8b3d77: Add `reverseOrderBy(query)` to reverse the sort direction and `NULL` placement for every key in a query.
- 67d14ef: Add `after` and `before`, which keep the rows after or before the values of the sort columns of a query, such as `db.form.orderBy("name", "id").after(lastForm).limit(20).select("id", "name")` for the page after the last record of the previous one.

## 0.43.0

### Minor Changes

- 3735bea: Filter records by the column values of their related records with an object under the name of the relation, such as `db.field.where({ form: { published: true } })`.

## 0.42.0

### Minor Changes

- f41b55b: Add `assumeNotNull`, which tells TypeScript that an expression is never `NULL`, such as a nullable column that the query filters by `not(field.hint.isNull())`.
- 1e36868: Add `affectsReads` to each mismatch of `findTableMismatches`, so that a test can ignore mismatches that do not affect tables that the application only reads.
- b206a05: Add `positionIn`, which gives the position of a value in a list, to sort records in the order of IDs from a search engine.
- 9db25a3: Support columns and a callback in one `select`, such as `db.form.select("id", "name", form => ({ fields: form.fields.select("label") }))`.
- 792eea5: Add `whereDefined`, which filters by the optional parameters of a search, skipping those that are `undefined`.

### Patch Changes

- fb23a33: Fix error TS4023 in a module that exports a helper whose `map` puts the record inside its result, such as `map(row => ({ form: row }))`, or a query that uses the helper.
- c0ec373: Fix missing fields in the result type of a query with a helper whose `map` spreads the record.
- 13b4bdf: Fix queries returning `NaN` for nonnumeric text or zero for blank text in number fields instead of raising `ResultDecodeError`.
- 05ea409: Fix a missing type error when a query conditionally selects a relation that the `Db` does not have.
- d0fc613: Fix the result type of a helper whose `map` nests the record, such as `map(row => ({ form: row }))`, to no longer expose an internal symbol property.
- 2830311: Fix the error of a filter such as `where({ id: undefined })` not naming the column or pointing at the call.
- Updated dependencies: kern-db@0.23.1

## 0.41.0

### Minor Changes

- aab0db5: Reject in types a query that allows a missing row, or whose value may be `NULL`, as a value of a column that is not nullable.
- c2462c5: Make a type of `transform` accept `null` only after `nullable()`, even when its `encode` takes `null`.
- 0b659f8: Add `transformWithNull` to convert application values to and from SQL `NULL`, including values used in object filters.
  Replace `type.nullableAs(decodeNull)` with `type.nullable().transformWithNull({ decodeNull })`.
- 6ac5d78: Query builders can call `type.castToText(valueSql)`, when available, to generate SQL for a column's PostgreSQL text representation.

### Patch Changes

- 1f4e393: Fix a type error when calling a method, such as `exists()`, on a query of a required relation after a helper that filters it only in some branches.
- 6ac5d78: Faster queries of related records.
- 1f4e393: Fix wrong result types of queries with a helper that filters after `map` and `take`: the result of an optional query lacked `undefined`.
- fd2cf23: Reject a key of `upsert` that may be `NULL`, such as a query for a nullable column of the key, which could insert another record on each call.
- ae8506a: Remove redundant subqueries from the SQL that loads related records.
- Updated dependencies: kern-db@0.23.0

## 0.40.0

### Minor Changes

- 788e9bc: Add `assumeNotNull()` to SQL fragments without a type so comparisons, the `coalesce` function, and the query method `.coalesce()` can infer a result without `null` when the SQL guarantees a value.
- 008f88d: Remove the type arguments of `sql` and `joinSql`, use fragments directly in assignments, conditions, comparisons, and counts, and select their values with `sql(type)`.
  Use `ScalarOperand` for an expression or a query of one value, including the grouping keys previously typed as `GroupTerm`.

### Patch Changes

- b85e763: Fix invalid TypeScript declarations when a library exports a bound generic operator such as `column.eq.bind(column)`.

## 0.39.0

### Minor Changes

- e9c8773: Add `defaultOnUpdate()` to fill a column that an update omits, such as `updatedAt`, when the update sets other columns.

## 0.38.0

### Minor Changes

- 0f32ef1: Type the template of `database.script()` to take only SQL fragments.
- b26cb71: Replace the `script` tag of `kern-orm/db` with `sqlText`, which renders SQL text without parameters from a template of fragments or from one fragment, such as `sqlText(identifier(schema, table))`.

### Patch Changes

- b26cb71: Throw on an invalid escape sequence, such as `\x` without hex digits, in the SQL templates of `kern-db`, such as `sql` and `database.query`.
- Updated dependencies: kern-db@0.22.0

## 0.37.0

### Minor Changes

- 4139de7: Export the `script` tag from `kern-orm/db` to build migration SQL with `identifier` and `literal`.
- 5d2ccd5: Add `listen` to the drivers to subscribe to PostgreSQL notifications on a connection that reconnects after it is lost.

### Patch Changes

- Updated dependencies: kern-db@0.21.0

## 0.36.0

### Minor Changes

- 5946156: Rename `literal` of `kern-orm`, which fills a selected field with a value from code, to `fixed`, its type `Literal` to `Fixed`, and the property `literal` of that type to `value`; `literal` of `kern-orm/db` and `kern-db`, which writes a value into SQL text, keeps its name.
- e9fc841: Add `recover(check, callback)` to queries to handle a matching statement error and continue the transaction.
- 36c6dac: Add `isUniqueViolation(error, constraint?)`, which checks whether an error is a violation of a unique constraint or index, optionally matching its name.

### Patch Changes

- Updated dependencies: kern-db@0.20.0

## 0.35.0

### Minor Changes

- 986999c: Add `columnNameOf`, which writes the database name of a column of `aliasOf` or `rowsOf` without the alias, such as in the column list of `INSERT` or a target of `SET`.
- 3b90305: Add `declareRows`, standalone and from `createTableFactory`, and `rowsOf`, which names a common table expression or a derived table in SQL text and references its columns by typed keys.
- d40352b: **Breaking:** A column reused from another table or view, such as `field.columns.formId`, is now named by its key in the new declaration instead of keeping its name; call `columnName()` on it to set the name.
- 84c12a9: Add `unsafeSql` to build an expression from trusted SQL text, and the type `SqlPart` for functions that take an expression or a fragment of `kern-orm/db`.

## 0.34.0

### Minor Changes

- 4ebc80d: Rename `defineTable`, `defineView`, and `defineSequence` to `declareTable`, `declareView`, and `declareSequence`.
- 2d25545: Add `explainStatement()` to `kern-db/testing` and `kern-orm/testing`: it executes a statement with `EXPLAIN ANALYZE` under its generic or custom plan in a transaction that rolls back, and returns the plan with its times, shared buffer blocks, and a method that finds its nodes.
- 1699cbf: Add `aliasOf`, which names a table with an alias in a SQL statement and gives its columns as typed expressions qualified by the alias; `columnsOf` takes the alias from it instead of the removed `alias` option.

### Patch Changes

- Updated dependencies: kern-db@0.19.0

## 0.33.0

### Minor Changes

- 50a5498: Add the built-in type `timestamptzPortable`, which reads a `timestamptz` with microsecond precision under any `DateStyle` and `TimeZone` settings and binds it back as the same instant under any `DateStyle`.

### Patch Changes

- Updated dependencies: kern-db@0.18.0

## 0.32.1

### Patch Changes

- Updated dependencies: kern-db@0.17.0

## 0.32.0

### Minor Changes

- 24b2b39: Use `db.$schema.$tables` and `db.$schema.$sequences` to look up descriptors by key on an `AnyDb`, or take `DbOf<typeof schema>` to access its bound entries.
- 632cb1b: Add `defineSequence()` to declare PostgreSQL sequences in a schema: interpolate a sequence of a `Db`, such as `db.formNumberSeq`, into SQL as its name in the PostgreSQL schema of the `Db`, and use its `nextval()`, `currval()`, and `setval()` in SQL and queries.

## 0.31.0

### Minor Changes

- c8622c2: Add `db.$queryOn(executor)`, the template of `db.$query` that runs its statement on a driver, a connection, or another executor of statements.

## 0.30.0

### Minor Changes

- 4f4be58: Add `literal()` to write a value into a statement as a SQL literal and `unsafeSql()` to write SQL text into it as it is, for the places that take no parameter.
- 4c3a3ed: Export the type `SqlQueryTemplate` of `database.query` and of the template that `queryOn()` returns.

### Patch Changes

- Updated dependencies: kern-db@0.16.0

## 0.29.0

### Minor Changes

- 32495e3: Add `joinSql(items, separator?)`, which joins SQL fragments and values into one fragment, such as the rows of a multi-row `VALUES`, to `kern-db`, `kern-orm/db`, and `kern-orm`.
- fa6aeaf: Add `bunSqlDriver` from `kern-orm/db/bun-sql` for Bun's built-in PostgreSQL client.
- 47bd12f: Add `catch()` and `finally()` of a Promise to the queries that execute when awaited: the queries of a `Db`, such as `db.form.select("id")` and `db.$query`, and those of `database.query` and `queryOn`.

### Patch Changes

- Updated dependencies: kern-db@0.15.0

## 0.28.0

### Minor Changes

- aca9182: Add `comment(label)`, which starts a statement with `/* label */`, to the queries of `database.query`, `queryOn`, and `db.$query`.

### Patch Changes

- Updated dependencies: kern-db@0.14.0

## 0.27.0

### Minor Changes

- d1a0998: A `param` that a statement repeats binds as one parameter in every query, not only in a query of `groupBy`.
- 1131d4e: Add `queryOn`, which starts a query of SQL text on a driver, a connection, or any other object with `execute`, such as ``queryOn(connection)`SELECT count(*) FROM job`.get(t.integer)``, with the template and the results of `database.query`.

### Patch Changes

- Updated dependencies: kern-db@0.13.0

## 0.26.0

### Minor Changes

- ac121e8: `columnsOf` takes the columns to select as its required second argument, `"*"` for all the columns of the table or an array of column keys, instead of selecting all the columns without the `columns` option.
- b3bae8d: Add `RecordOf`, which names the type of the record that `select` of a query of SQL text decodes from the columns of `columnsOf` or `createSqlColumns`.

### Patch Changes

- Updated dependencies: kern-db@0.12.0

## 0.25.0

### Minor Changes

- fb2df72: Add the types `jsonWithJsonNull` and `jsonbWithJsonNull`, which read and write a top-level JSON `null` value as `jsonNull` and `NULL` as `null`, such as `t.jsonbWithJsonNull.of<Payload | JsonNull>().nullable()`.
- df302b6: Add `nullableAs` to types, such as `t.jsonb.nullableAs(() => undefined)`, which reads `NULL` as `undefined` and a JSON `null` value as `null`.

### Patch Changes

- Updated dependencies: kern-db@0.11.0

## 0.24.0

### Minor Changes

- 495a983: Add `columnsOf`, which gives the columns of a table for a statement of `db.$query`.
  `select` reads them as the record of the row, which `nullable` makes `null` without a match of an outer join.
- b7ac15c: Add the `read` option of `defineType`, the SQL expression by which queries read the values of a custom type, such as `` read: value => `extract(epoch from ${value})` `` for a `timestamptz` read as seconds since the epoch.

### Patch Changes

- 530b7e4: Fix `select` on queries and mutations typing dynamically chosen columns as always present.
- Updated dependencies: kern-db@0.10.0

## 0.23.0

### Minor Changes

- db84299: Add `kern-orm/db/builder`, which re-exports `kern-db/builder`.

## 0.22.0

### Minor Changes

- 18b8a16: Add `query.comment(label)` to identify a query in PostgreSQL activity and logs.

### Patch Changes

- Updated dependencies: kern-db@0.9.1

## 0.21.0

### Minor Changes

- cc0f7e8: Add the `lockTimeout` option of `db.$transaction()` and `db.$session()`, which sets how long their queries can wait for each lock, in milliseconds, such as `db.$transaction(callback, { lockTimeout: 1000 })`.

### Patch Changes

- Updated dependencies: kern-db@0.9.0

## 0.20.0

### Minor Changes

- 4f3196d: Allow the callbacks of transactions, sessions, test helpers, and `runInOrchidTransaction()` to return a query directly without `async`, such as `db.$transaction(() => db.post.insert(values))`.
- fcfd1a5: Add `database.externalTransaction()`, which runs a callback in a transaction that another library started and ends, and `postgresJsConnection()` of `kern-db/postgres-js`, which adapts the client of a transaction of postgres.js for it.
- d2c66f2: Add the `getNativeParameters` option of `postgresJsDriver`, so that query builders can pass JavaScript values to postgres.js for serialization.
- d221b73: Read ordinary and materialized PostgreSQL views through typed queries with `defineView`.

  `createTableFactory(options)` returns `{ defineTable, defineView }` with a shared column naming convention.
  Change `const defineTable = createTableFactory(options)` to `const { defineTable } = createTableFactory(options)`.

### Patch Changes

- d509714: Fix queries running outside their transaction or session when an untyped callback returns them directly.
- Updated dependencies: kern-db@0.8.0

## 0.19.0

### Minor Changes

- 0210dc8: Add the arithmetic operators `add`, `sub`, `mul`, and `div` to number types, and `mod` to integers and `numeric`, such as `update(field => ({ position: field.position.add(1) }))`, with `arithmeticOperators` and `exactArithmeticOperators` for custom types.
- f2aa9b1: Add `database.openSession()`, which keeps a session open across callbacks until it is closed, such as to hold an advisory lock on one connection while a worker runs.
- 32df409: Add the `vector` type of pgvector, whose values are arrays of numbers, with the distances `l2Distance`, `negativeInnerProduct`, `cosineDistance`, and `l1Distance`, such as `db.document.orderBy(document => document.embedding.cosineDistance(embedding))`, and `vectorOperators` for other vector types.
- cb64c06: Return `DriverResult.columns` as objects with `name` and PostgreSQL type OID in `type`, including for results without rows; custom drivers and consumers of column names must use this metadata shape while values remain text or `null`.

### Patch Changes

- Updated dependencies: kern-db@0.7.0

## 0.18.0

### Minor Changes

- 833d542: Add `none()` to queries, which makes a query find no records and skips the database where the result is known without it.

## 0.17.0

### Minor Changes

- 4d75439: Add `default()` of types and columns, such as `t.text.default("draft")` or `t.uuid.default(() => randomUUID())`: inserts may omit such a column, and kern-orm inserts the value, the `sql` fragment, or the result of the function instead.

## 0.16.0

### Minor Changes

- 3c4785e: Add `findTableMismatches` to `kern-orm/testing`, which checks the tables of a `Db` against its PostgreSQL schema, such as after migrating in a test.
- ccc894e: `update` without a value to set, such as `update({})`, changes no record and resolves to the number or the selected fields of the records it chooses, instead of throwing.

### Patch Changes

- a8a91fc: Fix the type of `select()` without keys, which added every column of the table to the result.
- Updated dependencies: kern-db@0.6.1

## 0.15.0

### Minor Changes

- ab1cd7d: `bindSchema` takes a function that returns the database, such as from dependency injection, so that a module-level `db` runs each query on the database of the current context.

## 0.14.0

### Minor Changes

- 4f6a8e9: Add `isOpen` to an open test transaction, which tells whether it still runs callbacks or was closed, such as rolled back by the test transaction of the next browser test.

### Patch Changes

- Updated dependencies: kern-db@0.6.0

## 0.13.0

### Minor Changes

- b64ad58: Add `openTestFixture` and `openTestTransaction` to isolate browser tests against a running server in transactions that roll back after each test.
- 6e281ac: `ResultOf` takes a helper of `defineHelper` and gives the type of the records that it selects, such as `ResultOf<typeof selectSummary>`.
- fc7fcff: Fix test transactions failing every later query of a test once a query of the tested code outside a transaction failed, such as an insert that violates a unique constraint, and queries of a test failing beside a running transaction of the tested code; a test that passes also waits for the transactions that it started without awaiting them instead of failing.
- feabf2f: Add `wrapTest` to run `node:test` and `bun:test` tests in test transactions, which roll back as soon as a test times out; under `bun:test`, pass `onTestFinished` to `createTestHelpers` for that.

### Patch Changes

- Updated dependencies: kern-db@0.5.0

## 0.12.1

### Patch Changes

- Updated dependencies: kern-db@0.4.0

## 0.12.0

### Minor Changes

- 1cf41eb: Add helpers to read backend PIDs and wait for blocked statements in `kern-db/testing` and `kern-orm/testing`.
- 9923ac1: Add `isOutcomeUnknown`, which tells whether the outcome of a failed statement or transaction is unknown because its connection failed.

### Patch Changes

- Updated dependencies: kern-db@0.3.0

## 0.11.0

### Minor Changes

- 96bc354: Add `isDriver` and `isDatabase` to `kern-db` and `kern-orm/db`, which tell a driver and a database from another value, such as a client of PostgreSQL passed instead.

### Patch Changes

- Updated dependencies: kern-db@0.2.0

## 0.10.0

### Minor Changes

- 3622f85: Add `db.$pollLock()` and `database.pollLock()`, which wait for an advisory lock in a session.
- dc9d413: Add `db.$session()` and `database.session()`, which run statements on one connection outside a transaction, with a search path of their own, and `db.$isInTransactionBlock()` and `database.isInTransactionBlock()`, which tell whether a statement runs in a transaction block.
- 0601b5e: Add `db.$tryLock()` and `database.tryLock()`, which take an advisory lock without waiting, in a transaction or a session, and tell whether they took it.
- fe27753: Replace `database.bind(schema, options)` with `bindSchema(schema, database, options)`, which also accepts databases created by `createDatabase` from `kern-orm/db`.
- fe27753: Remove `database.coordinator`; the test helpers of `kern-orm/testing` take the database itself.
- 26dcd49: Add `createDatabase`, the `Driver` contract, and the errors of drivers and transactions to `kern-orm/db`.
- 4e48d07: Add `sql`, `identifier`, and `param` to `kern-orm/db`; the template of `database.script` takes their fragments instead of the expressions of `kern-orm`.
- 9f73ce7: `database.query()` takes the fragments of `kern-orm/db` instead of the expressions of `kern-orm`, and `db.$execute()` and `db.$compile()` no longer take a query of `db.$query`.
- 9176e59: Add `kern-orm/db`, which exports `defineType` to define a PostgreSQL type without operators and the query builder, and `kern-orm/db/types`, which exports the built-in types without operators; `defineType()` of `kern-orm` creates a type with operators from such a type.
- c3ad320: Add `defineType(type)`, which copies a type without its operators, such as `defineType(t.text)` to give text other operators.
- dc048fb: `describeDriverContract` requires a driver to reject the statements of a reserved connection that is lost outside a transaction with `ConnectionError`.
- 614dfd7: Replace `@kern-orm/postgres-js` and `@kern-orm/node-postgres` with `kern-orm/db/postgres-js` and `kern-orm/db/node-postgres`.
- 5ddebed: `sql` and `db.$query` reject an object interpolated as a value, which they passed as JSON; pass JSON with `param(t.jsonb, value)`.

### Patch Changes

- c3ad320: Fix a type being accepted where a type of more accepted values is expected, such as `t.text` as a `Type<string, string | number>`.
- b9a5cae: Fix the declarations of a module that imports only `kern-orm/types`, such as a module of column presets, which failed with TS2883 when it exported a derived type or a column.
- Updated dependencies: kern-db@0.1.0

## 0.9.0

### Minor Changes

- d5abb00: Remove `closesReservedConnections` from `Driver`: `describeDriverContract` runs the tests of a connection left in a transaction or lost for every driver.
- efa431e: Add `isQueryError`, which checks a `QueryError` by its PostgreSQL condition, such as `unique_violation`.
- 6d8d33f: Remove `TransactionFailure` and the argument of `release` of a `Connection`: a driver decides by itself whether a released connection returns to the pool. `describeDriverContract` checks that a driver closes a released connection left in a transaction and rejects a statement on the pool that leaves a transaction open.
- 05f7a9d: Fix a committed transaction rejecting when releasing its connection failed; such failures go to `onReleaseError` of `createDatabase`, or to `console.error` without it.
- 97f3214: Reject a transaction whose connection fails with `TransactionConnectionError`, whose `phase` tells whether it may have been committed. Such a transaction no longer commits when its callback catches the failure.
- a2e90c6: Add `isolation` to the options of transactions, test transactions, and test fixtures.

## 0.8.0

### Minor Changes

- 17acc74: Add `closesReservedConnections` to `Driver`, which tells whether a driver closes a reserved connection that it cannot return to the pool, `false` for postgres.js 3; `describeDriverContract` reads it from the driver instead of its option.
- c2a2ee9: Add `QueryError` and `ConnectionError`, which drivers reject with, and `toDriverError` to classify errors in custom drivers.

## 0.7.0

### Minor Changes

- cdcac34: `describeDriverContract` requires a closing driver to reject a statement or a script on the pool and a new connection requested right after `close()`.
- c5b57b2: Require `json` and `jsonb` columns that are not `nullable` and have no default in inserts and reject `null` as their value in types, and keep `null` among the values that `transform` returns for a type that accepts `null`, such as a `nullable` JSON column.
- c5b57b2: Add `of<T>()` to every type to narrow its values in TypeScript, such as `t.text.of<"draft" | "published">()` for a column that a `CHECK` constraint limits.
- 090606d: Add the `singleton` option of `defineTable` for a table of at most one row, whose query reads, upserts, updates, and deletes the row without a key or `all()`.
- d17bb23: Add `onConflict(...columns).doNothing()` after `insert` and `insertMany` to skip records that conflict with existing ones on a key.
- 1d6518f: Add `merge` and `update` after `onConflict(...columns)` to update the existing records that inserted records conflict with on a key.
- 834a6b6: Add `upsert(values)` after `find` and `findBy` to insert the record of the key with the values or set the values of the existing record in one statement.

## 0.6.0

### Minor Changes

- 6d7d67b: Add a `filter` option to aggregate functions and a `stringAgg` function with an optional `orderBy`.
- 9c1ce64: Add aggregate functions of expressions, `count`, `countDistinct`, `min`, `max`, `sum`, `avg`, `every`, and `some`, which select several aggregates in one statement.
- 674f7e3: Allow aggregate methods and `exists` after `distinct` and `distinctOn`, such as `count` of the distinct rows for the total of a page or of the first rows of `distinctOn` for the number of groups.
- 86719d7: Add query method `distinctOn`, which keeps the first row of each group of rows, such as the latest submission of each user.
- c328400: Add query method `distinct`, which removes duplicate rows, such as of `pluck` for `in`.
- 6eaf63b: Remove unnecessary `null` from grouped aggregate results and require nullable SQL for aggregates of enclosing queries.
- a5c7c03: Add query methods `groupBy` and `having`, which group the rows of a query and filter the groups by their aggregates.
- d118398: Read a key with parameters of a query of `groupBy` in `having`, and sort by it without selecting it, when every copy of the key uses the same `param(type, value)`.
- 111f87a: Pass the selected fields to the callback of `having` as its second parameter, with the operators of their types, such as `having((submission, selected) => selected.submissions.gt(1))`, or the value of a query made by `get` or `pluck`.
- 96bf6be: Add `use` of an insert, an update, and a delete, which takes a callback or a helper of `defineHelper` that selects fields, so that one helper serves a query and a mutation alike.
- 0af439c: Add query methods `forUpdate`, `forNoKeyUpdate`, `forShare`, and `forKeyShare`, which lock the rows that a query reads, including nested queries, until its transaction ends, with options `noWait` and `skipLocked`.
- 32631f1: Add `createTableFactory({ columnName })` to derive column names from their keys with `toSnakeCase` or any other function, such as `form_id` from `formId`, while preserving explicit `columnName` values.
- 89688cf: Add query methods `transform` and `map` to convert results in code, including results of nested queries and of inserts, updates, and deletes; a helper of `defineHelper` can call `map`.

### Patch Changes

- ae45149: Fix a query with an offset that returned a row its offset should skip when a nested query aggregated the rows of the query in a SQL fragment through a query in the fragment, such as ``sql`count(${db.form.where({ id }).get(() => form.id)})` ``.
- 9e3410f: Fix the type of `command` of `DriverResult`, which omitted `null` for a statement without a command tag, such as an empty text, and check that value in `describeDriverContract`.

## 0.5.0

### Minor Changes

- 4656c07: Add `defineExpression`, which defines a reusable expression of a table with arguments that queries can filter and sort by, select, and combine with other expressions.
- ad7884b: Add `describeDriverContract` to `kern-orm/testing`, which tests a custom driver in PostgreSQL with any supported test runner.
- 740af0d: Add `matches` to turn an object of column values into a Boolean expression for use in `select` and `defineExpression`.
- 6db2c8d: Allow a query of one value, such as of `get` or an aggregate, as a value of `insert`, `insertMany`, and `update`.
- e9e747c: Allow reading related records in the callbacks of `get`, `pluck`, the aggregate methods, and `update`, such as `db.form.pluck(form => form.fields.count())`.
- 7be282f: Remove `defineFilter`, which could apply its objects of column values to the table of another `where`; define reusable conditions with `defineExpression` and `matches` instead.

### Patch Changes

- ce0c36f: Fix type errors on literals of an enum column returned from the callbacks of `where` and `update`, such as `update(() => ({ status: "live" }))`.

## 0.4.0

### Minor Changes

- 4b826fe: Add `TRUE` and `FALSE`, constant conditions for a branch of a condition built in code.
- 833d083: Add `caseWhen` to choose a value based on conditions, with an explicit result type.
- b12e8a6: Add the functions `coalesce`, `greatest`, and `least`, which compute a value from expressions and queries, typed by their operands.
- 56030de: Add `literal` to select a value from code as a field of a record without sending it to PostgreSQL, such as `withHint ? field.hint : literal(null)`.
- e73620b: Add `lower`, `upper`, `trim`, and `length` operators of text expressions.

### Patch Changes

- 38cea9e: Fix invalid conditions such as `false` or a `Date` being treated as `TRUE` instead of throwing an error in `where`, `and`, `or`, and `not`.

## 0.3.0

### Minor Changes

- 20a8c17: Add `db.$lock()` and `database.lock()` to take an advisory lock of a key until the current transaction ends.
- a968de8: Add `db.$ensureTransaction()` and `database.ensureTransaction()` to run a callback in the current transaction or a new one, and `db.$isInTransaction()` and `database.isInTransaction()` to tell whether code runs in a transaction.
- 4e7885b: Pass a query of values to `in`, such as `form.id.in(db.submission.where({ userId }).pluck("formId"))`, to match any of its values.
- 94c2d9b: Sort by the value of a query, such as forms by the number of their fields with `orderBy(form => desc(form.fields.count()))`.
- e7b2956: Filter records by their related records, such as `db.form.where(form => form.fields.exists())`.
- db67b6c: Add `exists()` to tell whether a query has rows, such as whether each record has related records.
- 331f47b: Add `expr()` to queries of one value to apply operators to their value, such as `form.fields.count().expr().gt(3)`.
- e3fca0c: Use the value of another query in object conditions, operators, `in` lists, and the fallback of `coalesce`, such as `db.field.where({ formId: db.form.where({ name: "Feedback" }).get("id") })`.
- 4217081: Add `identifier` to name a table, a column, or another object known only at runtime in the templates of `sql`, `db.$query`, `db.$script`, `database.query`, and `database.script`.
- 836d47d: Interpolate a query into `sql`, `db.$query`, and `db.$script` as a subquery.

## 0.2.0

### Minor Changes

- 003d7d7: Add `db.$database` and `db.$schemaName`, which give the database that a `Db` is bound to and its PostgreSQL schema.
- 7bc3662: Add the `searchPath` option of `db.$transaction()` and `database.transaction()`, which sets the search path of the transaction; a nested transaction restores the search path of the enclosing one when it ends.

## 0.1.0

### Minor Changes

- ddf23b1: Initial release.
