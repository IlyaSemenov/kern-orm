# Older versions of PostgreSQL

kern-orm writes SQL for PostgreSQL 19, and tests only on it.
Known statements that an older version rejects:

- an `upsert` without values, whose [`ON CONFLICT DO SELECT`](../contributing/decisions/mutations/upsert-without-values.md) PostgreSQL 18 lacks;
- a nested query that holds a copy of an expression that is a key of `groupBy` ([aggregates](../contributing/architecture/queries/aggregates.md)).

Support them if applications need it, by a version that the application states, without which the SQL stays that of the newest version:

```ts
createDatabase({ driver, postgresVersion: 18 })

query.toSQL({ postgresVersion: 18 }) // a query without a Db
```

## Preliminary decisions

- The version is an option rather than read from the server, since `toSQL` compiles synchronously and without a connection.
- It is an option of the database rather than of its driver, since it is a fact of the server, which custom drivers would have to pass on, and rather than of `bindSchema`, since several `Db`s share a database.
  A `Db` compiles a statement before it resolves its database, so this order changes.
  The [function that returns the database](../docs/orm/schemas.md) may be unavailable outside a query, so compiling without executing, such as by `toSQL`, must not call it.
- The compiler reads it from `CompileOptions`, beside `schemaName`, and nodes describe what a statement does rather than its SQL, so that only the compiler chooses by the version.
- Where an older version has equivalent SQL, the compiler writes it, and otherwise it rejects with an error that names the required version, rather than writing SQL that behaves differently, such as an update that fires triggers for `upsert` without values.

## Open questions

- Which other statements an older version rejects: run the tests on PostgreSQL 18 to find them.
- Which versions CI tests, since a version is supported only when every test runs on it.
