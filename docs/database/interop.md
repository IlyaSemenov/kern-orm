# Interop with Other Libraries

An application that already runs its statements through another library, such as postgres.js or an ORM, can use kern-db beside it, on the same data and in the same transactions.
Move such an application to kern-db one function at a time, or call code built on kern-db from a transaction of the other library, such as to apply [migrations](../migrations/getting-started) in it.

## Transactions of another library

To run statements of the database in a transaction that another library started, pass a connection of that transaction and a callback to `database.externalTransaction`:

```ts
import { postgresJsConnection } from "kern-db/postgres-js"

await sql.begin(async tx => {
  const [form] = await tx`INSERT INTO form (name, published) VALUES ('Survey', false) RETURNING id`
  await database.externalTransaction(postgresJsConnection(tx), async () => {
    await database.query`
      INSERT INTO form_field (form_id, position, label) VALUES (${form.id}, 1, ${"Name"})
    `
  })
})
```

Every statement that the callback runs through `database` runs in that transaction, including statements in called functions, and commits or rolls back with it: the database neither starts nor ends the transaction.
In the callback, `database.transaction` starts a [nested transaction](./transactions#nested-transactions), and the code runs as in a transaction of the database: `database.isInTransaction()` returns `true`, and [advisory locks](./locks#advisory-locks) last until the transaction ends.

Keep the transaction open until `database.externalTransaction` settles, and roll it back when it rejects.
Wait for it to settle before you start another external transaction or run statements of the other library on the same connection: a nested transaction that rolls back would undo what they wrote meanwhile.

`postgresJsConnection` takes the postgres.js client of the transaction: the client that `sql.begin` or `sql.savepoint` passes to its callback, or a connection of `sql.reserve` on which the transaction has started.
Create `sql` without transforms of the column names or rows of results, as the client of a [driver](./drivers#postgres-js).
Passing `sql` itself to `postgresJsConnection` throws a `TypeError`, since its statements would run outside the transaction.

To continue the transaction after a statement fails, run the statement in a nested transaction and catch the rejection of `database.transaction`.
When PostgreSQL rejects a statement and you only catch the error, `sql.begin` or `sql.savepoint` rolls back and rejects, even if its callback resolves.

For a transaction of another client, pass an object with `execute` and `executeScript` that run on its connection as those of a connection of a [custom driver](./custom-drivers) do.
If the client would still roll back its transaction after `ROLLBACK TO SAVEPOINT` undid a failed statement, as postgres.js does, also add `openSavepoint`, which opens a savepoint of the client for a nested transaction.

`database.externalTransaction` rejects inside a transaction or a session of the database, and on a database created with `test: true`.

### Callbacks after the commit

Only the owner of the transaction knows when it commits, so [`database.afterCommit`](./transactions#running-code-after-the-commit) throws in `database.externalTransaction` unless the connection has `afterCommit`.
To run the callbacks, collect them with `afterCommit` and call them once `sql.begin` resolves:

```ts
import { postgresJsConnection } from "kern-db/postgres-js"

const callbacks: (() => Promise<void>)[] = []

await sql.begin(async tx => {
  const connection = {
    ...postgresJsConnection(tx),
    afterCommit(callback: () => Promise<void>) {
      callbacks.push(callback)
    },
  }
  await database.externalTransaction(connection, async () => {
    await database.query`UPDATE form SET published = true WHERE id = ${formId}`.take()
    database.afterCommit(() => notifySubscribers(formId))
  })
})

for (const callback of callbacks) {
  await callback()
}
```

Call them only after a commit, which the end of `sql.begin` does not always mean:

- After `tx.rollback()`, `sql.begin` resolves too: drop the callbacks.
- After `tx.prepare(name)`, it resolves before the commit: keep the callbacks until your `COMMIT PREPARED` succeeds.
- `begin` and `savepoint` of the client of a transaction, such as `tx`, run a savepoint: drop its callbacks when it rolls back, and otherwise call them only after the outermost transaction commits.

### Without a database

When your application has no database of kern-db, such as when it only applies the [migrations of a package](../migrations/package-migrations) in a transaction of another library, call `runInExternalTransaction` with the connection, and use the database that it passes to the callback:

```ts
import { runInExternalTransaction } from "kern-db"
import { postgresJsConnection } from "kern-db/postgres-js"
import { migrate } from "kern-migrations"

await sql.begin(tx =>
  runInExternalTransaction(postgresJsConnection(tx), database => migrate(database, migrations)),
)
```

The database runs its statements only in that transaction, as in the callback of `database.externalTransaction`, and has no connections of its own: its statements reject after the callback.

If the callback uses kern-orm on a PostgreSQL version older than 19, pass [`postgresVersion`](../orm/postgresql-versions) in the third argument, such as `{ postgresVersion: 17 }`.

## ORMs and query builders

To share a transaction of an ORM or a query builder that runs on postgres.js, pass `postgresJsConnection` the postgres.js client of that transaction, which the library must give you.

### Knex and Objection.js

`createKnexInterop` of `@kern-orm/knex-interop` creates a Knex instance that runs its queries and transactions on a `database`, also without kern-orm; see [Knex and Objection.js Interop](../orm/knex-interop).

### Orchid ORM

An application of Orchid ORM that moves to kern-orm shares its connection pool and transactions through `@kern-orm/orchid-interop`; see [Orchid ORM Interop](../orm/orchid-interop).

To run code of kern-db, such as migrations, in a transaction of an Orchid instance that keeps its own pool and transactions, pass the database, or only a callback that receives a database for the call, to `runInOrchidTransaction` of the same package, which does not require kern-orm; see [Run kern-orm code in transactions of Orchid](../orm/orchid-interop#run-kern-orm-code-in-transactions-of-orchid).
