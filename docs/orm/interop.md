# Interop with Other Libraries

An application that already runs its queries through another library, such as postgres.js or another ORM, can use kern-orm beside it, on the same data and in the same transactions.
Move such an application to kern-orm one function at a time, or call code built on Kern from a transaction of the other library, such as to apply [migrations](../migrations/getting-started) in it.

## Transactions of another library

To run queries in a transaction that another library started, pass a connection of that transaction and a callback to `db.$database.externalTransaction`:

```ts
import { postgresJsConnection } from "kern-orm/db/postgres-js"

await sql.begin(async tx => {
  const [form] = await tx`INSERT INTO form (name, published) VALUES ('Survey', false) RETURNING id`
  await db.$database.externalTransaction(postgresJsConnection(tx), async () => {
    await db.field.insert({ formId: form.id, position: 1, label: "Name" })
  })
})
```

Every query of that database in the callback runs in that transaction, including queries in called functions, and commits or rolls back with it: kern-orm neither starts nor ends the transaction.
When `db` takes the [database of the current context](./schemas#database-of-the-current-context), its function must return that database throughout the callback: a query of another database runs outside the transaction.
In the callback, `$transaction` starts a [nested transaction](./transactions#nested-transactions), and the code runs as in a transaction of kern-orm: `db.$isInTransaction()` returns `true`, and [advisory locks](./locks#advisory-locks) last until the transaction ends.

Keep the transaction open until `externalTransaction` settles, and roll it back when it rejects.
Wait for it to settle before you start another external transaction or run queries of the other library on the same connection: a nested transaction that rolls back would undo what they wrote meanwhile.

`postgresJsConnection` takes the postgres.js client of the transaction: the client that `sql.begin` or `sql.savepoint` passes to its callback, or a connection of `sql.reserve` on which the transaction has started.
Create `sql` without transforms of the column names or rows of results, as the client of a [driver](../database/drivers#postgres-js).
Passing `sql` itself to `postgresJsConnection` throws a `TypeError`, since its statements would run outside the transaction.

To continue the transaction after a query fails, run the query in a nested transaction and catch the rejection of `$transaction`, or call [`recover`](./errors#continuing-a-transaction-after-an-error) of the query.
When PostgreSQL rejects a query and you only catch the error, `sql.begin` or `sql.savepoint` rolls back and rejects, even if its callback resolves.

For a transaction of another client, pass an object with `execute` and `executeScript` that run on its connection as those of a connection of a [custom driver](../database/custom-drivers) do.
If the client would still roll back its transaction after `ROLLBACK TO SAVEPOINT` undid a failed query, as postgres.js does, also add `openSavepoint`, which opens a savepoint of the client for a nested transaction.

`externalTransaction` rejects inside a transaction or a session of the database, and on a database created with `test: true`.

### Callbacks after the commit

Only the owner of the transaction knows when it commits, so [`$afterCommit`](./transactions#running-code-after-the-commit) throws in `db.$database.externalTransaction` unless the connection has `afterCommit`.
To run the callbacks, collect them with `afterCommit` and call them once `sql.begin` resolves:

```ts
import { postgresJsConnection } from "kern-orm/db/postgres-js"

const callbacks: (() => Promise<void>)[] = []

await sql.begin(async tx => {
  const connection = {
    ...postgresJsConnection(tx),
    afterCommit(callback: () => Promise<void>) {
      callbacks.push(callback)
    },
  }
  await db.$database.externalTransaction(connection, async () => {
    await db.form.find(formId).update({ published: true })
    db.$afterCommit(() => notifySubscribers(formId))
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

## Other ORMs

To share a transaction of an ORM or a query builder that runs on postgres.js, pass `postgresJsConnection` the postgres.js client of that transaction, which the library must give you.

### Knex and Objection.js

`@kern-orm/knex-interop` runs the queries of Knex and Objection on the database of kern-orm, so that they share one connection pool and the transactions that either starts; see [Knex and Objection.js Interop](./knex-interop).

### Orchid ORM

`@kern-orm/orchid-interop` runs the queries of Orchid on the database of kern-orm, so that both ORMs share one connection pool and the transactions that either starts; see [Orchid ORM Interop](./orchid-interop).

To run code of kern-orm, such as migrations, in a transaction of an Orchid instance that keeps its own pool and transactions, call `runInOrchidTransaction` of the same package; see [Run kern-orm code in transactions of Orchid](./orchid-interop#run-kern-orm-code-in-transactions-of-orchid).
