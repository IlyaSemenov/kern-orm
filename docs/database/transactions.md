# Transactions

To run statements in a transaction, pass a callback to `database.transaction`: the transaction commits when the callback resolves and rolls back when it rejects.

```ts
import * as t from "kern-db/types"

await database.transaction(async () => {
  const formId = await database.query`
    INSERT INTO form (name, published) VALUES (${"Survey"}, false) RETURNING id
  `.get(t.uuid)
  await database.query`
    INSERT INTO form_field (form_id, position, label)
    VALUES (${formId}, 1, ${"Name"}), (${formId}, 2, ${"Email"})
  `
})
```

Every statement in the callback joins the transaction automatically, including statements in called functions.
A callback can also return a query without `async`, such as ``() => database.query`UPDATE form SET published = true WHERE id = ${formId}` ``, and its statement runs in the transaction.

A statement started from the callback after the transaction has finished fails instead of running outside of it.

When the rollback after an error fails too, such as after an error of the callback, `database.transaction` rejects with a `SuppressedError` that keeps the original error in its `suppressed` chain.

When the connection of the transaction fails, `database.transaction` rejects with a [`TransactionConnectionError`](./errors#lost-connections) instead, whose `cause` is the error it would reject with otherwise, such as that `SuppressedError`.
A transaction whose connection fails before `COMMIT`, such as in a statement of the callback, rolls back even if the callback catches the error and resolves; one whose connection fails during `COMMIT` may have been committed.
Await every statement in the callback, since the failure of one that it did not await may come too late for the rollback.

## Nested transactions

To roll back only the failed part of a transaction, call `database.transaction` inside it: the callback runs in a nested transaction, a PostgreSQL savepoint.
A failed nested transaction rolls back only its own changes, and the changes of a successful one are committed together with the enclosing transaction:

```ts
await database.transaction(async () => {
  try {
    await database.transaction(async () => {
      // ...
    })
  } catch {
    // Only the nested transaction is rolled back.
  }
  // The enclosing transaction continues.
})
```

Await the statements of the enclosing transaction before you start a nested one, and do not run both with `Promise.all`.
While a nested transaction runs, the enclosing one accepts no statements, callbacks of `database.afterCommit`, or other nested transactions.

In a [transaction of another library](./interop#transactions-of-another-library), that library decides what it commits after a statement failed.

## Joining the current transaction

To write a function of several statements that must run in a transaction, while its callers may already run one, pass its body to `database.ensureTransaction`: inside a transaction, the callback joins it without a nested transaction; outside of one, it starts a transaction.

```ts
export function clearForm(formId: string) {
  return database.ensureTransaction(async () => {
    await database.query`DELETE FROM form_field WHERE form_id = ${formId}`
    await database.query`UPDATE form SET published = false WHERE id = ${formId}`
  })
}
```

A failed callback that joined a transaction does not roll back its own changes: the enclosing transaction commits them unless it fails too.
To roll back only the changes of the callback, use a [nested transaction](#nested-transactions) instead.

To check whether the code runs in a transaction, call `database.isInTransaction()`.
For example, call another service, such as a payment provider, only outside a transaction: a transaction that rolls back after the call cannot undo it.
To make the call once the transaction commits, use [`afterCommit`](#running-code-after-the-commit).

A [test transaction](./testing) does not itself count as a transaction for `isInTransaction` or `ensureTransaction`, so that the tested code runs as in production: outside a `database.transaction` of the test, `database.isInTransaction()` returns `false`, and `database.ensureTransaction` starts a nested transaction.

## Running code after the commit

To run code once the transaction commits, such as to send a notification or to clear a cache, pass a callback to `database.afterCommit`:

```ts
export function publishForm(formId: string) {
  return database.ensureTransaction(async () => {
    await database.query`UPDATE form SET published = true WHERE id = ${formId}`.take()
    database.afterCommit(() => notifySubscribers(formId))
  })
}
```

When the caller of `publishForm` already runs a transaction, the callback waits for the commit of that transaction and does not run if it rolls back.
A [nested transaction](#nested-transactions) that rolls back also drops the callbacks added in it.
Outside a transaction, `database.afterCommit` throws, so add the callback inside `database.transaction` or `database.ensureTransaction`.

The callbacks run one after another in the order in which they were added, outside the transaction: their statements do not roll back with it and do not use its [search path](#search-path) and lock timeout.
The outermost `database.transaction` resolves after the callbacks, which run in its `AsyncLocalStorage` context: a value that the application sets only inside the transaction, such as the current tenant, is not set in them.
To let it resolve without waiting for slow work, start the work without returning its promise, and handle its errors in the callback:

```ts
database.afterCommit(() => {
  notifySubscribers(formId).catch(error => logger.error(error))
})
```

An error of a callback does not reject `database.transaction`, since the changes are committed; to log such errors, pass [`onAfterCommitError`](./errors#failures-after-the-commit).

A callback is lost when the process ends before it runs, and it does not run when the connection fails during `COMMIT`, although the changes may have been committed.
For work that must not be lost, enqueue a job in the transaction: keep the jobs in the same database, such as with [kern-jobs](https://ilyasemenov.github.io/kern-jobs/database-clients#kern-orm-and-kern-db), whose enqueues join `database.transaction`, so that a job starts only once the transaction commits.

## Isolation level

To run a transaction at an isolation level other than the default of the database, pass `isolation`: `"read committed"`, `"repeatable read"`, or `"serializable"`.

```ts
await database.transaction(
  async () => {
    const lastPosition = await database.query`
      SELECT max(position) FROM form_field WHERE form_id = ${formId}
    `.get(t.integer.nullable())
    await database.query`
      INSERT INTO form_field (form_id, position, label)
      VALUES (${formId}, ${(lastPosition ?? 0) + 1}, ${"Name"})
    `
  },
  { isolation: "serializable" },
)
```

At `repeatable read` and `serializable`, PostgreSQL rejects a transaction that conflicts with a concurrent one with a [`serialization_failure` error](./errors): run the transaction again then.

A nested transaction runs at the isolation level of its transaction, which PostgreSQL sets for the whole transaction, so a nested transaction with another `isolation` rejects without running its callback.
When you pass `isolation`, do not change the level in the transaction from SQL, such as with `SET TRANSACTION`: a nested transaction is checked against the `isolation` that you passed.

## Read-only transactions

To prevent accidental writes in a transaction that only reads, such as for a report, pass `readOnly: true`.
Add `isolation: "repeatable read"` for its statements to read from one snapshot, such as to compare the fields of two forms while other transactions change them:

```ts
const fields = await database.transaction(
  async () => ({
    form1: await database.query`
      SELECT position, label FROM form_field WHERE form_id = ${formId1} ORDER BY position
    `.select({ position: t.integer, label: t.text }),
    form2: await database.query`
      SELECT position, label FROM form_field WHERE form_id = ${formId2} ORDER BY position
    `.select({ position: t.integer, label: t.text }),
  }),
  { isolation: "repeatable read", readOnly: true },
)
```

A write or a statement that [locks rows](./locks#locking-rows) rejects with a [`read_only_sql_transaction` error](./errors).
You can still change and lock the rows of existing temporary tables.

Nested transactions of a read-only transaction are read-only too.
A nested transaction can also be read-only on its own: once it ends, the enclosing transaction can write again.
A nested transaction with `readOnly: false` inside a read-only transaction rejects without running its callback, since PostgreSQL does not let it write.

::: details Long reports at `serializable`
A `serializable` transaction that only reads can still fail with a `serialization_failure` error, or make a concurrent one fail.
To avoid it for a long report, pass `deferrable: true` with `isolation: "serializable"` and `readOnly: true`: the transaction then waits for a snapshot for which such failures cannot happen.
PostgreSQL may have to wait a long time for such a snapshot.

PostgreSQL ignores `deferrable` for a transaction that is not both `serializable` and read-only.
Nested transactions ignore it, including those in a [test transaction](./testing), since PostgreSQL sets it only for a whole transaction.
:::

## Search path

To run SQL whose unqualified names resolve in a PostgreSQL schema of your choice, such as SQL that creates tables in the schema of a new tenant, pass the schemas as `searchPath`:

```ts
await database.transaction(
  async () => {
    await database.script`
      CREATE SCHEMA tenant_3;
      CREATE TABLE form (id uuid PRIMARY KEY, name text NOT NULL);
    `
  },
  { searchPath: ["tenant_3", "extensions"] },
)
```

The search path applies to the statements of the callback, including those of its nested transactions, until the transaction ends; a nested transaction with its own `searchPath` then restores the search path of the enclosing one.

## Lock timeout

To limit how long a statement of the transaction waits for each lock, pass `lockTimeout`; see [Lock timeout](./locks#lock-timeout).

## Transactions of another library

To run statements in a transaction that another library started, such as postgres.js or an ORM, see [Interop with Other Libraries](./interop#transactions-of-another-library).
