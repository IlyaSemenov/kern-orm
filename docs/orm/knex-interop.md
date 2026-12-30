# Knex and Objection.js Interop

To move an application from Knex or Objection.js to kern-orm one function at a time, connect both with `@kern-orm/knex-interop`.
The existing Knex and Objection queries and the new kern-orm queries then run on one connection pool, in the same transactions.
To replace the migrations of Knex, see [Moving from another migrator](../migrations/adopting), which takes Knex as its example.

::: warning Experimental
The adapter supports Knex 2.5.1 and later releases of Knex 2, Knex 3 from 3.0.1, and the releases of Objection.js 3 and 4 that work with them, and not every feature of Knex.
Check the [limitations](#limitations) against your application before you connect it.
:::

## Install

Install the adapter and a [supported version of `pg`](../database/drivers#node-postgres) beside `kern-orm` and your versions of Knex and Objection:

```sh
npm install @kern-orm/knex-interop kern-orm pg
```

The adapter converts values with `pg`, also when your database runs on another [driver](../database/drivers).

With older releases, such as Knex 2.5.1 and Objection 3.0.1, set `skipLibCheck: true` in `tsconfig.json`: their declarations fail to type-check without it.
TypeScript still checks the code of your application.

## Create the instance

Replace the call of `knex` with `createKnexInterop`, pass it the `database` that your kern-orm schema is bound to, and give the instance to your models:

```ts [src/db.ts]
import { createKnexInterop } from "@kern-orm/knex-interop"
import { bindSchema } from "kern-orm"
import { createDatabase } from "kern-orm/db"
import { nodePostgresDriver } from "kern-orm/db/node-postgres"
import { Model } from "objection"
import { Pool } from "pg"

import { schema } from "./schema"

export const database = createDatabase({
  driver: nodePostgresDriver(new Pool({ connectionString: process.env.DATABASE_URL })),
})
export const db = bindSchema(schema, database)

export const knex = createKnexInterop(database)
Model.knex(knex)
```

Import `db` in new and converted code, and `knex` and your models in the rest.

Pass the options of Knex that do not configure connections, such as `postProcessResponse` or the mappers of Objection, in `knex`:

```ts
import { knexSnakeCaseMappers } from "objection"

const knex = createKnexInterop(database, { knex: knexSnakeCaseMappers() })
```

Configure the connections, such as the size of the pool, in the client that you pass to the [driver](../database/drivers) of the database.

Close the `database` when the application stops: `knex.destroy()` leaves it open.

To see the queries of both libraries while you debug the application, pass `log: true` to `createDatabase`, and leave out `debug` of Knex, which would log those of Knex again.
The [log](./logging) has the parameters of the queries, which may hold personal data and secrets, so use it in development only.

## Share transactions

Start a transaction with either library, and the queries of both run in it:

```ts
await db.$transaction(async () => {
  const form = await Form.query().insert({ name: "Survey", published: false })
  await db.field.insert({ formId: form.id, position: 1, label: "Name" })
})

await Form.transaction(async trx => {
  await db.field.where({ formId }).delete()
  await Form.query(trx).deleteById(formId)
})
```

The transaction rolls back the changes of both when the callback rejects.
`knex.transaction`, `transaction` of Objection, and `trx.transaction` work in the same way.

Existing code keeps passing `trx` to its queries, and a query without `trx` joins the transaction of the code that runs it too.
A query that ran outside the transaction for lack of its `trx`, such as a record of an attempt that must stay after a rollback, therefore becomes a part of the transaction: run it after the transaction instead.

A transaction started inside another, with either library, is a [nested transaction](./transactions#nested-transactions), also when it is started with `knex.transaction` rather than `trx.transaction`.

`trx.commit(value)` and `trx.rollback(error)` work as in Knex: the transaction resolves with the value or rejects with the error, which can be any value, and `trx.rollback()` without an error rolls back and resolves by default.
Await them before you run anything else: other queries started before they resolve can still run in the transaction.

Pass `isolationLevel` with `read committed`, `repeatable read`, or `serializable` to set the isolation level of a transaction that is not nested.
When you pass a level, do not change it in the transaction from SQL, such as with `SET TRANSACTION`: a nested transaction is checked against the level that you passed.

Pass `readOnly: true` to make PostgreSQL reject the writes of a [read-only transaction](./transactions#read-only-transactions).
It applies to a nested transaction too, while Knex ignores it there.

### Recovering from a failed query

To continue a transaction after PostgreSQL rejects a query, such as for a unique name of a form, run the query in a nested transaction, as PostgreSQL requires:

```ts
await Form.transaction(async trx => {
  try {
    await trx.transaction(async nested =>
      Form.query(nested).insert({ name: "Survey", published: false }),
    )
  } catch (error) {
    if (!(error instanceof UniqueViolationError && error.constraint === "form_name_key")) {
      throw error
    }
    await Form.query(trx).insert({ name: "Survey (copy)", published: false })
  }
})
```

When the callback catches the error without a nested transaction and resolves, the transaction rejects, since PostgreSQL rolls it back; Knex resolves then, although nothing is committed.

### Parallel transactions

Nested transactions of one `trx` started at once, such as in `Promise.all`, run one after another.
Start them with `trx.transaction`: a nested transaction started with `knex.transaction` or `Model.transaction` rejects while another one is running.

## Share transactions with Orchid ORM

When the application also uses Orchid ORM, create the database with [`createOrchidInterop`](./orchid-interop) and pass it to `createKnexInterop`.
Choose the [`codecs`](./orchid-interop#choose-the-codecs) by the driver that your application used Orchid with; this example is for `orchid-orm/node-postgres`:

```ts [src/db.ts]
import { createKnexInterop } from "@kern-orm/knex-interop"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { nodePostgresCodecs } from "@kern-orm/orchid-interop/codecs/node-postgres"
import { bindSchema } from "kern-orm"
import { Model } from "objection"

import { FormTable } from "./legacy/form.table"
import { schema } from "./schema"

export const { database, createOrchid } = await createOrchidInterop({
  connection: { databaseURL: process.env.DATABASE_URL! },
  codecs: nodePostgresCodecs(),
})
export const orchid = createOrchid({ form: FormTable })
export const db = bindSchema(schema, database)

export const knex = createKnexInterop(database)
Model.knex(knex)
```

The queries of Objection, Orchid ORM, and kern-orm then run in one transaction, whichever library starts it.

## Test

Create the database with `test: true` in tests, and use the [test helpers](./testing) of kern-orm:

```ts
export const database = createDatabase({
  driver: nodePostgresDriver(new Pool({ connectionString: process.env.DATABASE_URL })),
  test: process.env.NODE_ENV === "test",
})
```

A test transaction covers the queries and transactions of Knex and Objection too, without a `trx` that the tests pass around.

[Tests that commit](./tests-that-commit) cover them too: in such a test, they run in the database of the test, so you can check what concurrent transactions of Objection and kern-orm do to each other.

## Values and errors

Knex and Objection queries return the same values and accept the same parameters as over `pg`, such as timestamps as `Date`: the adapter converts them with `pg`, including the parsers that you set with `pg.types.setTypeParser`.
To use other parsers, pass an object with `getTypeParser` in `types`:

```ts
import { TypeOverrides } from "pg"

const types = new TypeOverrides()
// The OID of bigint.
types.setTypeParser(20, BigInt)

const knex = createKnexInterop(database, { types })
```

When PostgreSQL rejects a query, or the `COMMIT` of a transaction that Knex or Objection started, you get an error of `pg`, with its `code`, `constraint`, and other fields, whichever driver the database uses.
Objection therefore recognizes the error of a query, such as with `UniqueViolationError`.
The `cause` of the error of `pg` is the [`QueryError` of kern-orm](./errors).
When PostgreSQL rejects the `COMMIT` of `db.$transaction`, you get that `QueryError` itself.
Errors of the connection and of the lifetime of a transaction are the [errors of kern-orm](./errors).

## Limitations

An instance of `createKnexInterop` has these limitations:

- A transaction needs a callback that returns a promise.
  `knex.transaction()` without a callback, a provider of `knex.transactionProvider()`, and `transaction.start` and `Model.startTransaction` of Objection reject, as does a callback that only chains `trx.commit` and `trx.rollback` to its queries without returning them.
- The transaction option `connection` and the isolation levels `read uncommitted` and `snapshot`, are not supported.
  A nested transaction cannot change the isolation level: with another `isolationLevel` than that of its transaction it rejects, while Knex ignores the option.
- Transaction and savepoint commands in `raw`, such as `BEGIN` and `ROLLBACK TO SAVEPOINT`, reject.
- `raw` runs one statement.
  Run a script of several statements with `database.script()`.
- In code that the callback of a transaction did not start, such as in another request that got its `trx`, `trx.transaction` rejects, and so does `trx.batchInsert` without `transacting`, since it starts a nested transaction.
  Other queries of the `trx` run in its transaction there, but reject while a nested transaction is running in it.
  [`onStatement`](./logging#request-context) then sees the `AsyncLocalStorage` of the transaction rather than of the other request.
- A query without `trx` that runs after its transaction has finished, such as in a callback that the transaction left in a timer, rejects instead of running outside of it.
- `stream()` and `pipe()` of a query, `connection()`, `timeout()` with `cancel`, and `options()`, such as `rowMode`, are not supported.
- `knex.client` has no pool and gives no connection of `pg`, such as for `LISTEN` or `COPY`.
  Listen to notifications with [`listen` of the driver](../database/drivers#notifications), and use a client of your own for the rest.
- A binary parameter, such as a `Buffer`, a `Uint8Array`, or a `Buffer` that `toPostgres` returns, is sent as the text of a `bytea`.
  A `bytea` column stores its bytes, while a parameter of another type gets the text, such as `\x6162` in a `text` column, or rejects it.
- A result of `raw` has `command`, `rowCount`, `rows`, and `fields`, whose items have only the `name` and `dataTypeID` of a column.
- Outside a transaction, the statements of one query of `knex.schema` can run on different connections of the pool.
- The `query` events of Knex do not include `BEGIN`, `COMMIT`, and the commands of savepoints.
  [`onStatement`](./logging#transactions) of the database receives them.
- The migrations and seeds of Knex are not tested with the adapter: run them with a native instance, such as by the `knex` command, or [move them to kern-migrations](../migrations/adopting).
