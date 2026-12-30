# kern-db

## 1.2.0

### Minor Changes

- 431abbf: Add the `postgresVersion` option of `createDatabase()` and `runInExternalTransaction()`, which states the major version of an older server for query builders, and `database.postgresVersion`, `19` by default.

## 1.1.0

### Minor Changes

- 263e1f3: Add the `readOnly` and `deferrable` options of `database.transaction()`, such as `database.transaction(callback, { readOnly: true })` to prevent accidental writes when generating a report.

## 1.0.0

### Major Changes

- 20f920a: The public API is stable as of 1.0: breaking changes require a new major version.

## 0.27.0

### Minor Changes

- abd1c6f: Add `isForeignKeyViolation(error, constraint?)` to detect foreign key violations, including those caused by `ON DELETE RESTRICT`.

## 0.26.0

### Minor Changes

- 8ead00f: Add `db.$afterCommit()` and `database.afterCommit()`, which run a callback after the current transaction commits.
- b150afa: Hide the members `fields` and `presence` of a `SqlColumns`, and remove the type `SqlColumnsField`.
- 372aa23: Remove the type-only properties `SqlQuery.types` and `SqlColumns.hasKey` from the public API.
- 4ed00ce: Fix TypeScript errors when emitting the declarations of a module that imports only `kern-db/builder` or `kern-orm/db/builder`.
- 21e133d: With `postgresJsConnection`, `sql.begin` now commits the remaining changes when you catch the rejection of a nested transaction that rolled back a failed statement; the connection of another client can allow the same by the new optional `openSavepoint` of `ExternalConnection`.
- 0edab30: Add `followsSchema(type)` to `kern-db/builder`, which tells a query builder whether to qualify the name of a type with the PostgreSQL schema of a statement.
- b150afa: Hide the members `strings` and `values` of a `SqlFragment`.
- 4ad5fec: Add `checkIdentifierLength` to `kern-db/builder`, which rejects a name longer than 63 bytes in UTF-8.
- b2f4278: Move the TypeScript types that only emitted declarations name, such as `SqlQueryState`, from the root to `kern-db/internal`, whose types may change in any minor version, and those for query builders, such as `ResultRows`, to `kern-db/builder`.
- f795e8d: Add the `composite` option of `defineType` for composite types, and `isComposite(type)` to `kern-db/builder`, which tells a query builder to cast a parameter that it compares with a value of such a type.
- b150afa: Recognize a SQL fragment with `isSqlFragment(value)` of `kern-db/builder` instead of `value instanceof SqlFragment`; `SqlFragment` is exported only as a type.
- 4ad5fec: Reject names of schemas longer than 63 bytes in UTF-8 in the `searchPath` option of transactions and sessions.
- e5948a5: Require postgres.js 4.4.0 or later.
- 36bc584: Make the `SqlQuery` constructor private. Use `startSqlQuery` to create a query.
- 9193630: Remove `createStatement`: write a statement as `{ text, parameters }`.
  Import `isType` from `kern-db/builder`.

### Patch Changes

- 256a581: Fix TypeScript errors when emitting the declarations of a module that imports only the entry point of a driver or of tests, such as `kern-db/postgres-js` or `kern-orm/testing`.
- c90321f: Fix `instanceof` being false for errors of another copy of the package in the application, such as `NotFoundError` or `MigrationError`.
- 178efe1: Fix a memory leak on Node.js when `runInExternalTransaction()` is called repeatedly.
- e5948a5: Set `unsent` of `ConnectionError` when postgres.js refuses the authentication method of the server by `require_auth`.

## 0.25.0

### Minor Changes

- 48af6b2: Add `isTransactionControl` to `kern-db/builder` to recognize a statement of SQL text that begins or ends a transaction or works with a savepoint.

## 0.24.0

### Minor Changes

- 411054e: Add `log: true` to a database to print its statements to the console with their parameters and duration, and `onStatement` to pass them to a logger of your own.
- 1b0939b: Add `wrapTestWithCommits` and `getCommitTestDriver` to `createTestHelpers` to test what concurrent transactions do to each other: each test declared with `wrapTestWithCommits` runs in a new copy of a prepared database, where its transactions commit on connections of their own.
- d5bd27a: Add `startTemporaryPostgres` to `kern-db/testing` to run tests on a temporary PostgreSQL server, without a configured test database.

### Patch Changes

- 965965b: Fix a race that could let a transaction in a session commit without an unawaited statement that failed with `ConnectionError`.

## 0.23.1

### Patch Changes

- 13b4bdf: Fix queries returning `NaN` for nonnumeric text or zero for blank text in number fields instead of raising `ResultDecodeError`.
- 62e52f2: Speed up `quoteIdentifier` and `identifier` for names without quotes.

## 0.23.0

### Minor Changes

- c2462c5: Make a type of `transform` accept `null` only after `nullable()`, even when its `encode` takes `null`.
- 0b659f8: Add `transformWithNull` to convert application values to and from SQL `NULL`.
  Replace `type.nullableAs(decodeNull)` with `type.nullable().transformWithNull({ decodeNull })`.
- 6ac5d78: Query builders can call `type.castToText(valueSql)`, when available, to generate SQL for a column's PostgreSQL text representation.

## 0.22.0

### Minor Changes

- 0f32ef1: Type the template of `database.script()` to take only SQL fragments.
- b26cb71: Replace the `script` tag with `sqlText`, which renders SQL text without parameters from a template of fragments, such as `` sqlText`COMMENT ON TABLE ${identifier(table)} IS ${literal(comment)}` ``, or from one fragment, such as `sqlText(identifier(schema, table))`.

### Patch Changes

- b26cb71: Throw on an invalid escape sequence, such as `\x` without hex digits, in the SQL templates of `kern-db`, such as `sql` and `database.query`.

## 0.21.0

### Minor Changes

- 4139de7: Add the `script` tag to build SQL text for later execution from fragments such as `identifier` and `literal`.
- 5d2ccd5: Add `listen` to the drivers to subscribe to PostgreSQL notifications on a connection that reconnects after it is lost.

## 0.20.0

### Minor Changes

- 36c6dac: Add `isUniqueViolation(error, constraint?)`, which checks whether an error is a violation of a unique constraint or index, optionally matching its name.

## 0.19.0

### Minor Changes

- 2d25545: Add `explainStatement()` to `kern-db/testing` and `kern-orm/testing`: it executes a statement with `EXPLAIN ANALYZE` under its generic or custom plan in a transaction that rolls back, and returns the plan with its times, shared buffer blocks, and a method that finds its nodes.

## 0.18.0

### Minor Changes

- 50a5498: Add the built-in type `timestamptzPortable`, which reads a `timestamptz` with microsecond precision under any `DateStyle` and `TimeZone` settings and binds it back as the same instant under any `DateStyle`.

## 0.17.0

### Minor Changes

- 388adcf: Add `runInExternalTransaction()` of kern-db, which runs a callback with a database of a transaction that another library started, and let `runInOrchidTransaction()` pass such a database to its callback when called without one.

## 0.16.0

### Minor Changes

- 4f4be58: Add `literal()` to write a value into a statement as a SQL literal and `unsafeSql()` to write SQL text into it as it is, for the places that take no parameter.
- 4c3a3ed: Export the type `SqlQueryTemplate` of `database.query` and of the template that `queryOn()` returns.

## 0.15.0

### Minor Changes

- 32495e3: Add `joinSql(items, separator?)`, which joins SQL fragments and values into one fragment, such as the rows of a multi-row `VALUES`, to `kern-db`, `kern-orm/db`, and `kern-orm`.
- fa6aeaf: Add `bunSqlDriver` from `kern-db/bun-sql` for Bun's built-in PostgreSQL client.
- 47bd12f: Add `catch()` and `finally()` of a Promise to the queries that execute when awaited: the queries of a `Db`, such as `db.form.select("id")` and `db.$query`, and those of `database.query` and `queryOn`.

## 0.14.0

### Minor Changes

- aca9182: Add `comment(label)`, which starts a statement with `/* label */`, to the queries of `database.query`, `queryOn`, and `db.$query`.

## 0.13.0

### Minor Changes

- d1a0998: `database.query` and `queryOn` bind a `param` that a statement repeats as one parameter.
- 1131d4e: Add `queryOn`, which starts a query of SQL text on a driver, a connection, or any other object with `execute`, such as ``queryOn(connection)`SELECT count(*) FROM job`.get(t.integer)``, with the template and the results of `database.query`.

### Patch Changes

- 69f5b83: Faster encoding and decoding of `bytea` values.
- c4b275d: Faster decoding of `date`, `time`, `timestamp`, and `timestamptz` values.
- f1b9ba9: Faster decoding of arrays with quoted elements.
- db22877: Stricter decoding of `boolean`, `bytea`, and `vector` values, which rejects text in a format other than that of PostgreSQL.

## 0.12.0

### Minor Changes

- b3bae8d: Add `RecordOf`, which names the type of the record that `select` of a query of SQL text decodes from the columns of `columnsOf` or `createSqlColumns`.

## 0.11.0

### Minor Changes

- fb2df72: Add the types `jsonWithJsonNull` and `jsonbWithJsonNull`, which read and write a top-level JSON `null` value as `jsonNull` and `NULL` as `null`, such as `t.jsonbWithJsonNull.of<Payload | JsonNull>().nullable()`.
- df302b6: Add `nullableAs` to types, such as `t.jsonb.nullableAs(() => undefined)`, which reads `NULL` as `undefined` and a JSON `null` value as `null`.

## 0.10.0

### Minor Changes

- b7ac15c: Add the `read` option of `defineType`, the SQL expression by which queries read the values of a custom type, such as `` read: value => `extract(epoch from ${value})` `` for a `timestamptz` read as seconds since the epoch.
- 495a983: Add `createSqlColumns` to `kern-db/builder`, which creates the columns of a record that a statement of SQL text selects; `select` of `database.query` reads them as a nested record.
  Add `cutIdentifier` to `kern-db/builder`, which cuts a name to fit a number of bytes in any server encoding.

## 0.9.1

### Patch Changes

- ce8f3d6: Tell in the errors of date and `bytea` values in another `DateStyle` or `bytea_output` that the connection options of the client can set them.

## 0.9.0

### Minor Changes

- cc0f7e8: Add the `lockTimeout` option of `database.transaction()`, `database.session()`, and `database.openSession()`, which sets how long their statements can wait for each lock, in milliseconds, such as `database.transaction(callback, { lockTimeout: 1000 })`.

## 0.8.0

### Minor Changes

- 4f3196d: Allow the callbacks of transactions, sessions, test helpers, and `runInOrchidTransaction()` to return a query directly without `async`, such as `db.$transaction(() => db.post.insert(values))`.
- fcfd1a5: Add `database.externalTransaction()`, which runs a callback in a transaction that another library started and ends, and `postgresJsConnection()` of `kern-db/postgres-js`, which adapts the client of a transaction of postgres.js for it.
- d2c66f2: Add the `getNativeParameters` option of `postgresJsDriver`, so that query builders can pass JavaScript values to postgres.js for serialization.

### Patch Changes

- d509714: Fix queries running outside their transaction or session when an untyped callback returns them directly.

## 0.7.0

### Minor Changes

- f2aa9b1: Add `database.openSession()`, which keeps a session open across callbacks until it is closed, such as to hold an advisory lock on one connection while a worker runs.
- 32df409: Add the `vector` type of pgvector, whose values are arrays of numbers.
- cb64c06: Return `DriverResult.columns` as objects with `name` and PostgreSQL type OID in `type`, including for results without rows; custom drivers and consumers of column names must use this metadata shape while values remain text or `null`.

### Patch Changes

- 9a0ce84: Reduce peak memory usage when reading large results through the postgres.js driver.

## 0.6.1

### Patch Changes

- ccc894e: `describeDriverContract` also checks that a driver reports the number of rows of a `SELECT`.

## 0.6.0

### Minor Changes

- 4f6a8e9: Add `isOpen` to an open test transaction, which tells whether it still runs callbacks or was closed, such as rolled back by the test transaction of the next browser test.

## 0.5.0

### Minor Changes

- b64ad58: Add `openTestFixture` and `openTestTransaction` to isolate browser tests against a running server in transactions that roll back after each test.
- fc7fcff: Fix test transactions failing every later query of a test once a query of the tested code outside a transaction failed, such as an insert that violates a unique constraint, and queries of a test failing beside a running transaction of the tested code; a test that passes also waits for the transactions that it started without awaiting them instead of failing.
- feabf2f: Add `wrapTest` to run `node:test` and `bun:test` tests in test transactions, which roll back as soon as a test times out; under `bun:test`, pass `onTestFinished` to `createTestHelpers` for that.

## 0.4.0

### Minor Changes

- 2ca43cc: Add `error.unsent` to `ConnectionError`, for which `isOutcomeUnknown` returns `false` when it is `true`, and require `createUnreachableDriver` in `describeDriverContract`.

## 0.3.0

### Minor Changes

- 1cf41eb: Add helpers to read backend PIDs and wait for blocked statements in `kern-db/testing` and `kern-orm/testing`.
- 9923ac1: Add `isOutcomeUnknown`, which tells whether the outcome of a failed statement or transaction is unknown because its connection failed.

## 0.2.0

### Minor Changes

- 96bc354: Add `isDriver` and `isDatabase` to `kern-db` and `kern-orm/db`, which tell a driver and a database from another value, such as a client of PostgreSQL passed instead.

## 0.1.0

### Minor Changes

- 614dfd7: Release `kern-db`, the database layer of `kern-orm`, which works without the ORM.
