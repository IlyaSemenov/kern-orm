# Older versions of PostgreSQL

kern-orm writes SQL for PostgreSQL 19, and CI tests only on it.
In a run of the `test` script on PostgreSQL 17.12 and 18.7, both rejected only two statements of the packages:

- an `upsert` without values, whose [`ON CONFLICT DO SELECT`](../contributing/decisions/mutations/upsert-without-values.md) PostgreSQL 18 lacks;
- a nested query that holds a copy of an expression that is a key of `groupBy` ([aggregates](../contributing/architecture/queries/aggregates.md)).

They fail with the errors of PostgreSQL, `syntax error at or near "SELECT"` and `subquery uses ungrouped column "form.id" from outer query`, which do not name the required version.
Of the 4125 tests, 4 failed on PostgreSQL 18 for these statements, and 8 on PostgreSQL 17: the other 4 themselves use what it lacks, a not-null constraint added by `ADD CONSTRAINT`, `NOT ENFORCED`, and a condition name of PL/pgSQL.
The run skipped the tests of `startTemporaryPostgres`.

Managed services offer a new major version months after its release, and applications upgrade later still, so this limits which applications can adopt kern-orm.

Support them by a version that the application states, without which the SQL is that for PostgreSQL 19, also in later versions of 1.x:

```ts
createDatabase({ driver, postgresVersion: 18 })

query.toSQL({ postgresVersion: 18 }) // a query without a Db
```

## Preliminary decisions

- The option is an addition, so it can come in a minor version of 1.x.
- The default stays PostgreSQL 19 in 1.x, since a statement that needs a newer version would break an application that states none; a feature of a newer version requires the option.
- The version is an option rather than read from the server, since `toSQL` compiles synchronously and without a connection.
- It is an option of the database rather than of its driver, since it is a fact of the server, which custom drivers would have to pass on, and rather than of `bindSchema`, since several `Db`s share a database.
  A `Db` compiles a statement before it resolves its database, so this order changes.
  The [function that returns the database](../docs/orm/schemas.md) may be unavailable outside a query, so compiling without executing, such as by `toSQL`, must not call it.
- The compiler reads it from `CompileOptions`, beside `schemaName`, and nodes describe what a statement does rather than its SQL, so that only the compiler chooses by the version.
- Where an older version has equivalent SQL, the compiler writes it, and otherwise it rejects with an error that names the required version, rather than writing SQL that behaves differently, such as an update that fires triggers for `upsert` without values.

## Open questions

- Whether CI tests PostgreSQL 17 and 18 before the option exists, with the tests of the two statements and of newer syntax skipped there, so that the documentation can state that these versions work apart from the two statements.
