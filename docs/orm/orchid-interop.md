# Orchid ORM Interop

To move an application from Orchid ORM to kern-orm one function at a time, connect both with `@kern-orm/orchid-interop`.
The existing Orchid queries and the new kern-orm queries then run on one connection pool, in the same transactions.
To run code of kern-orm, such as migrations, in the transactions of an Orchid instance that you keep as it is, call [`runInOrchidTransaction`](#run-kern-orm-code-in-transactions-of-orchid) instead.
To replace the migrations of Orchid ORM, see [Moving from rake-db](../migrations/adopting#rake-db).

::: warning Experimental
The adapter supports Orchid ORM 1.x (1.79.3 or later) and postgres.js 4 (4.4.0 or later), and not every feature of Orchid ORM.
Check the [limitations](#limitations) against your application before you connect it.
:::

## Install

Install the adapter beside `kern-orm` and the supported versions of Orchid ORM and postgres.js:

```sh
npm install @kern-orm/orchid-interop kern-orm orchid-orm postgres@4
```

To only [run code of kern-db in transactions of Orchid](#run-kern-orm-code-in-transactions-of-orchid), install `kern-db` instead of `kern-orm`.

Set `skipLibCheck: true` in `tsconfig.json`: the declarations of Orchid ORM fail to type-check without it.
TypeScript still checks the code of your application.

## Create the database

Replace the call of `orchidORM` with `createOrchidInterop`, pass the same tables to the `createOrchid` it returns, and bind your kern-orm schema to the `database`.
[Choose the codecs](#choose-the-codecs) by the entry point that your application imported `orchidORM` from:

::: code-group

```ts [orchid-orm/postgres-js]
import { bindSchema } from "kern-orm"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { postgresJsCodecs } from "@kern-orm/orchid-interop/codecs/postgres-js"

import { UserTable } from "./legacy/user.table"
import { schema } from "./schema"

export const { database, createOrchid } = await createOrchidInterop({
  connection: { databaseURL: process.env.DATABASE_URL! },
  codecs: postgresJsCodecs(),
})
export const orchid = createOrchid({ user: UserTable })
export const db = bindSchema(schema, database)
```

```ts [orchid-orm/node-postgres]
import { bindSchema } from "kern-orm"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { nodePostgresCodecs } from "@kern-orm/orchid-interop/codecs/node-postgres"

import { UserTable } from "./legacy/user.table"
import { schema } from "./schema"

export const { database, createOrchid } = await createOrchidInterop({
  connection: { databaseURL: process.env.DATABASE_URL! },
  codecs: nodePostgresCodecs(),
})
export const orchid = createOrchid({ user: UserTable })
export const db = bindSchema(schema, database)
```

:::

Import `db` in new and converted code, and `orchid` in the rest.

Pass the connection options of postgres.js, such as `databaseURL` and `max`, in `connection`, the options of `createDatabase`, such as `log`, in `database`, and the other options of `orchidORM`, such as `schema`, as the second argument of `createOrchid`.
`createOrchidInterop` connects to the database, so it returns a promise; await it in the module, as above, which requires ES modules.

`database` and `orchid` share one connection pool.
When the application stops, close `database`: `$close` of `orchid` rejects.
For scripts that import `database`, pass `unref_sockets: true` in `connection` to [let them exit](../database/drivers#let-scripts-exit).

To see the queries of both ORMs while you debug the application, pass `database: { log: true }`, and leave out `log` of `createOrchid`, which would log those of Orchid again.
The [log](./logging) has the parameters of the queries, which may hold personal data and secrets, so use it in development only.

::: details Parameters of queries in `onStatement`
`parameters` of a kern-orm query are PostgreSQL text, such as `"1"`.
Those of an Orchid query are JavaScript values with `postgresJsCodecs`, such as `1` or a `Date`, and text with `nodePostgresCodecs`.
:::

## Choose the codecs

postgres.js and node-postgres convert some parameters and results of queries differently.
Pass the codecs of the driver that your application used Orchid with, and keep the `schemaConfig` of your tables, so that Orchid queries convert values as before:

- `postgresJsCodecs()` after `orchid-orm/postgres-js`.
- `nodePostgresCodecs()` after `orchid-orm/node-postgres`.
  Keep `pg` installed, in version 8 (8.23.1 or newer).

With either set of codecs, the queries run on postgres.js, so pass its options in `connection`, such as `connect_timeout` instead of `connectionTimeoutMillis` of node-postgres.

::: danger Wrong codecs can go unnoticed
postgres.js encodes a string that you pass for a `json` or `jsonb` parameter in SQL text, also when it is JSON already, while node-postgres sends it as it is:

```ts
const manager = JSON.stringify({ manager: true })

await orchid.user.whereSql`roles @> ${manager}::jsonb`
```

For a user whose `roles` are `{"manager": true}`, the condition is true with `nodePostgresCodecs`, and false with `postgresJsCodecs`, which compares `roles` with the string `"{\"manager\":true}"`.
In the same way, `jsonb_set(data, '{notes}', ${JSON.stringify(notes)})` stores the notes with `nodePostgresCodecs`, and a string of their JSON with `postgresJsCodecs`.
PostgreSQL reports no error, so with the wrong codecs a check of access such as `NOT (roles @> ...)` can let in users that it must keep out.
:::

::: details Differences of `nodePostgresCodecs` from node-postgres

- A binary parameter, such as a `Buffer`, is sent as the text of a `bytea`.
  A `bytea` column stores its bytes, while a parameter of another type gets the text, such as `\x6162` in a `text` column, or rejects it.
- A result of `orchid.$query` or `orchid.$queryArrays` has only `rowCount`, `rows`, and `fields`, whose items have only the `name` of a column.

:::

### Parsers of node-postgres

With `nodePostgresCodecs`, the parsers that you set with `pg.types.setTypeParser` apply to Orchid queries as before.
To use other parsers, or those of your copy of `pg` when the adapter resolves another one, pass an object with `getTypeParser` in `types`:

```ts
import { TypeOverrides } from "pg"

const types = new TypeOverrides()
// The OID of bigint.
types.setTypeParser(20, BigInt)

const codecs = nodePostgresCodecs({ types })
```

As in Orchid over node-postgres, no parser applies to `date`, `timestamp`, `timestamptz`, `point`, and `circle`, which Orchid reads as text.

## Connect several Orchid instances

If your application has several Orchid instances, such as one for the registry of tenants and one for the tables of a tenant, create each of them with the same `createOrchid`.
For example, add the registry to the module above:

```ts [src/db.ts]
import { TenantTable } from "./legacy/tenant.table"

export const registry = createOrchid({ tenant: TenantTable }, { schema: "registry" })
```

All instances share transactions with each other and with `db`.

The `schema` and `log` options of `$withOptions` and `$transaction` apply only to the instance you call.
To choose the schema for `db` and all instances in a transaction, pass [`searchPath`](./transactions#search-path) to `db.$transaction`: it applies to the tables without a schema of their own, such as those of `orchid`, but not of `registry`.

## Share transactions

Start a transaction with either ORM, and the queries of both run in it:

```ts
await db.$transaction(async () => {
  const user = await orchid.user.create({ email })
  await db.profile.insert({ userId: user.id, name })
})

await orchid.$transaction(async () => {
  await db.profile.where({ userId }).delete()
  await orchid.user.find(userId).delete()
})
```

A transaction started inside another, with either ORM, is a [nested transaction](./transactions#nested-transactions).
`$ensureTransaction` and `$isInTransaction` of Orchid see the transactions of kern-orm, as those of kern-orm see the transactions of Orchid.

Pass `READ COMMITTED`, `REPEATABLE READ`, or `SERIALIZABLE` to `orchid.$transaction` to set the isolation level, and `readOnly` and `deferrable` in its options to run a [read-only or deferrable transaction](./transactions#read-only-transactions).
A nested transaction applies `readOnly` too, while Orchid ignores it there: with `readOnly: false` inside a read-only transaction, it rejects.

Recover from a failed Orchid query in a transaction with `.catch()`, `.catchUniqueError()`, or `.recoverable()`, as before.
A [`ConnectionError`](./errors), such as of a value that postgres.js fails to serialize with `postgresJsCodecs`, still rolls back the whole transaction.
With `nodePostgresCodecs`, a value that `pg` fails to serialize rejects before the query is sent, so catching the error is enough to continue.

::: details Isolation levels in SQL text
When you pass an isolation level, do not change it in the transaction from SQL text, such as with `SET TRANSACTION`: a nested transaction is checked against the level that you passed.
:::

::: details Recoverable writes of `.none()`
A recoverable write of `.none()`, such as `.none().orCreate(data).recoverable()`, rolls back only a failure of its statement, as in Orchid: when its `transform` throws, the created row stays.
It cannot select relations.
To roll back such a write as a whole, or to select relations in it, run it without recovery in a `db.$transaction()` of its own and catch the error outside that call.
:::

## Run code after the commit

After-commit hooks of Orchid run once the outermost transaction commits, whichever ORM started it:

```ts
await db.$transaction(async () => {
  const user = await orchid.user.create({ email })
  orchid.$afterCommit(() => sendWelcomeEmail(user.id))
  await db.profile.insert({ userId: user.id, name })
})
```

So do `afterCreateCommit`, `afterUpdateCommit`, `afterDeleteCommit`, and `afterSaveCommit` of tables and queries.
In a transaction, the hooks follow the rules of [`db.$afterCommit`](./transactions#running-code-after-the-commit), which differ from those of Orchid:

- The outermost transaction waits for the hooks, so a slow hook delays its caller.
- An error of a hook goes to [`onAfterCommitError`](./errors#failures-after-the-commit) of the `database` options instead of causing an `unhandledRejection`.
- `catchAfterCommitError` of a query receives the errors of the hooks of that query only, instead of `onAfterCommitError`.

Outside a transaction, the hooks work as in Orchid: the query does not wait for them, and an error without a handler causes an `unhandledRejection`.

::: details Order and errors of the hooks in a transaction

- The hooks run one after another in the order in which they were added, but those of the same query start together.
- The errors of the hooks of one query come as one `AfterCommitError` of Orchid, whose `result` is the records of that query.
- An error of a callback of `catchAfterCommitError` goes to `onAfterCommitError` in an `AggregateError`.

:::

## Test

Pass `database: { test: process.env.NODE_ENV === "test" }` to `createOrchidInterop`, and create the [test helpers](./testing) of kern-orm with the `database` it returns.

A test transaction of kern-orm covers the queries of both ORMs.
A query outside a transaction does not wait for its after-commit hooks, so wait for their work in the test: their queries reject once the test ends.
Replace the `testTransaction` of Orchid in your tests with the test helpers of kern-orm: the adapter does not support it.

[Tests that commit](./tests-that-commit) cover the queries of both ORMs too.
Take `connectToDatabase` from the result of `createOrchidInterop` and pass it as `connect`:

```ts
export const { database, createOrchid, connectToDatabase } = await createOrchidInterop(/* ... */)

export const testWithCommits = wrapTestWithCommits(runnerTest, {
  connect: connectToDatabase,
  prepare: () => migrate(db, migrations),
})
```

It connects to the database of the test with the options of `connection`, on a pool of its own.
Do not pass a driver that you create yourself: PostgreSQL can reject Orchid queries that have values on it, and their errors can lack fields.

## Values and errors

With the [codecs of the driver](#choose-the-codecs) that your application used before, Orchid queries parse results as before, such as timestamps as strings.
kern-orm queries return the values of their [types](./types), whatever the codecs.

When PostgreSQL rejects a query of an Orchid table, it rejects with the `QueryError` of Orchid, with its `code`, `constraint`, and other fields, as before.
When PostgreSQL rejects a query of SQL text, such as `orchid.$query`, it rejects with the [`QueryError` of kern-orm](./errors) instead of the error of the driver.
Errors of the connection and of the lifetime of a transaction are the [errors of kern-orm](./errors).

## Limitations

The Orchid instances of `createOrchidInterop` have these limitations:

- The isolation level `READ UNCOMMITTED` and the `role` and `setConfig` options of Orchid are not supported.
  The postgres.js options in `connection` set the initial value of a setting on every connection of the pool, such as `connection: { connection: { statement_timeout: 5000 } }`, and `user` sets the role that the pool logs in with.
  To set `search_path` or `lock_timeout` for one transaction, pass [`searchPath`](./transactions#search-path) or [`lockTimeout`](./transactions#lock-timeout) to `db.$transaction`.
  Both apply to the queries of both ORMs.
  The adapter has no equivalent of `role` and of other settings of `setConfig` for one transaction or one callback of `$withOptions`, such as for the role of the current tenant.
- The connection options `schema`, `setConfig`, `connectRetry`, and `types`, and the transforms of results in `transform`, such as `postgres.camel`, are not supported.
- Queries run without prepared statements, as the queries of kern-orm do: the `autoPreparedStatements` option of Orchid has no effect.
- With `postgresJsCodecs`, queries of `orchid` with values do not run in a [transaction of another library](./interop#transactions-of-another-library) on a connection of `postgresJsConnection`, which sends only the text parameters of kern-orm: PostgreSQL rejects such a query for its missing parameters.
- A query of SQL text, such as `orchid.$query`, runs one statement.
  Run a script of several statements with `database.script()`.
- The adapter rejects direct transaction and savepoint commands in a query of SQL text, such as `BEGIN`, `COMMIT`, and `ROLLBACK TO SAVEPOINT`: start transactions with `orchid.$transaction` or `db.$transaction`.

::: details Arrays of types defined in the database
This applies to Orchid queries with `postgresJsCodecs`.

postgres.js loads the types defined in the database once, when a query first meets one of them.
A result column of an array of a type that was not committed by then, such as of an enum that a migration creates while the application runs, comes to Orchid queries as its text; the Orchid instances of a new call of `createOrchidInterop` read it as an array.

In `prepare` of `wrapTestWithCommits`, an array of an enum that it creates can come as its text too; the tests read it as an array.

`fetch_types: false` in `connection` turns off the loading of these types, so a result column of an array of any type defined in the database comes as its text.
:::

## Run kern-orm code in transactions of Orchid

To run code of kern-orm in a transaction of an Orchid instance that keeps its own pool and transactions, without `createOrchidInterop`, call `runInOrchidTransaction`.
For example, apply [migrations](../migrations/applying) in a test transaction of Orchid, which rolls them back with the fixtures of the tests:

```ts
import { runInOrchidTransaction } from "@kern-orm/orchid-interop"
import { migrate } from "kern-migrations"
import { testTransaction } from "orchid-orm"
import { createDb } from "orchid-orm/postgres-js"

const qb = createDb({ databaseURL: process.env.DATABASE_URL! })

await testTransaction.start(qb)
await runInOrchidTransaction(qb, db.$database, () => migrate(db, migrations))
```

In the callback, the queries of the database that you pass run in the innermost transaction of `qb` that is running, also a nested or a test transaction, and commit or roll back with it, as in an [external transaction](./interop#transactions-of-another-library).
Pass the instance of `createDb` or `orchidORM` of `orchid-orm/postgres-js` that started that transaction.
In code without kern-orm, such as a package that takes a database, pass a `Database` of kern-db:

```ts
await runInOrchidTransaction(qb, database, () => migrate(database, migrations))
```

When your application has no database of kern-db, such as when it only applies the [migrations of a package](../migrations/package-migrations), pass only the callback, and use the database that it receives:

```ts
await runInOrchidTransaction(qb, database => migrate(database, migrations))
```

That database runs its queries only in the transaction of Orchid, and they reject after the callback.
If the callback uses kern-orm on a PostgreSQL version older than 19, pass a database created with [`postgresVersion`](./postgresql-versions) instead.

When you call `runInOrchidTransaction` in the callback of a transaction of Orchid, let its rejection reject that callback.

Limitations:

- `$transaction` of Orchid does not wait for the callbacks of [`db.$afterCommit`](./transactions#running-code-after-the-commit).
- In a test transaction of Orchid, `db.$afterCommit` throws unless a `$transaction` of Orchid runs `runInOrchidTransaction`.
- A query of kern-orm that PostgreSQL rejects cannot be recovered from by catching its error or with a nested `db.$transaction`: `runInOrchidTransaction` rejects, and the transaction of Orchid rolls back.
  To recover, run the query in a nested transaction of Orchid and catch the rejection of that transaction.

::: details Nested transactions of Orchid in `runInOrchidTransaction`

- Await every query of kern-orm before the callback of the nested transaction returns: a query that fails later also rolls back the enclosing transaction.
- Inside a nested `db.$transaction`, add the callbacks of `db.$afterCommit` after the transaction of Orchid resolves: a callback added in the transaction of Orchid runs even if that transaction rolls back.

:::
