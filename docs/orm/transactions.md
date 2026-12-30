# Transactions

To run queries in a transaction, pass a callback to `$transaction`: the transaction commits when the callback resolves and rolls back when it rejects.

```ts
await db.$transaction(async () => {
  const formId = await db.form.insert({ name: "Survey", published: false }).get("id")
  await db.field.insertMany([
    { formId, position: 1, label: "Name" },
    { formId, position: 2, label: "Email" },
  ])
})
```

Every query in the callback joins the transaction automatically, including queries in called functions.
A callback can also return a query without `async`, such as `() => db.form.find(formId).update({ published: true })`, and the query runs in the transaction.
The transaction belongs to the database, so it also covers [other schemas](./multiple-schemas) bound to it.

A query started from the callback after the transaction has finished fails instead of running outside of it.

When the rollback after an error fails too, such as after an error of the callback, `$transaction` rejects with a `SuppressedError` that keeps the original error in its `suppressed` chain.

When the connection of the transaction fails, `$transaction` rejects with a [`TransactionConnectionError`](./errors#lost-connections) instead, whose `cause` is the error it would reject with otherwise, such as that `SuppressedError`.
A transaction whose connection fails before `COMMIT`, such as in a query of the callback, rolls back even if the callback catches the error and resolves; one whose connection fails during `COMMIT` may have been committed.
Await every query in the callback, since the failure of one that it did not await may come too late for the rollback.

## Nested transactions

To roll back only the failed part of a transaction, call `$transaction` inside it: the callback runs in a nested transaction, a PostgreSQL savepoint.
A failed nested transaction rolls back only its own changes, and the changes of a successful one are committed together with the enclosing transaction:

```ts
await db.$transaction(async () => {
  try {
    await db.$transaction(async () => {
      // ...
    })
  } catch {
    // Only the nested transaction is rolled back.
  }
  // The enclosing transaction continues.
})
```

Await the queries of the enclosing transaction before you start a nested one, and do not run both with `Promise.all`.
While a nested transaction runs, the enclosing one accepts no queries, callbacks of `$afterCommit`, or other nested transactions.

To continue a transaction after an error of one query, call [`recover`](./errors#continuing-a-transaction-after-an-error) of the query, which runs it in a nested transaction.

In a [transaction of another library](./interop#transactions-of-another-library), that library decides what it commits after a query failed.

## Joining the current transaction

To write a function of several queries that must run in a transaction, while its callers may already run one, pass its body to `$ensureTransaction`: inside a transaction, the callback joins it without a nested transaction; outside of one, it starts a transaction.

```ts
export function clearForm(formId: string) {
  return db.$ensureTransaction(async () => {
    await db.field.where({ formId }).delete()
    await db.form.find(formId).update({ published: false })
  })
}
```

A failed callback that joined a transaction does not roll back its own changes: the enclosing transaction commits them unless it fails too.
To roll back only the changes of the callback, use a [nested transaction](#nested-transactions) instead.

To check whether the code runs in a transaction, call `$isInTransaction()`.
For example, call another service, such as a payment provider, only outside a transaction: a transaction that rolls back after the call cannot undo it.
To make the call once the transaction commits, use [`$afterCommit`](#running-code-after-the-commit).

A [test transaction](./testing) does not itself count as a transaction for `$isInTransaction` or `$ensureTransaction`, so that the tested code runs as in production: outside a `$transaction` of the test, `$isInTransaction()` returns `false`, and `$ensureTransaction` starts a nested transaction.

## Running code after the commit

To run code once the transaction commits, such as to send a notification or to clear a cache, pass a callback to `db.$afterCommit`:

```ts
export function publishForm(formId: string) {
  return db.$ensureTransaction(async () => {
    await db.form.find(formId).update({ published: true })
    db.$afterCommit(() => notifySubscribers(formId))
  })
}
```

When the caller of `publishForm` already runs a transaction, the callback waits for the commit of that transaction and does not run if it rolls back.
A [nested transaction](#nested-transactions) that rolls back also drops the callbacks added in it.
Outside a transaction, `db.$afterCommit` throws, so add the callback inside `$transaction` or `$ensureTransaction`.

The callbacks run one after another in the order in which they were added, outside the transaction: their queries do not roll back with it and do not use its [search path](#search-path) and lock timeout.
The outermost `$transaction` resolves after the callbacks, which run in its `AsyncLocalStorage` context: a value that the application sets only inside the transaction, such as the current tenant, is not set in them.
To let it resolve without waiting for slow work, start the work without returning its promise, and handle its errors in the callback:

```ts
db.$afterCommit(() => {
  notifySubscribers(formId).catch(error => logger.error(error))
})
```

An error of a callback does not reject `$transaction`, since the changes are committed; to log such errors, pass [`onAfterCommitError`](./errors#failures-after-the-commit).

A callback is lost when the process ends before it runs, and it does not run when the connection fails during `COMMIT`, although the changes may have been committed.
For work that must not be lost, enqueue a job in the transaction: keep the jobs in the same database, such as with [kern-jobs](https://ilyasemenov.github.io/kern-jobs/database-clients#kern-orm-and-kern-db), whose enqueues join `$transaction`, so that a job starts only once the transaction commits.

## Isolation level

To run a transaction at an isolation level other than the default of the database, pass `isolation`: `"read committed"`, `"repeatable read"`, or `"serializable"`.

```ts
await db.$transaction(
  async () => {
    const lastPosition = await db.field.where({ formId }).max("position")
    await db.field.insert({ formId, position: (lastPosition ?? 0) + 1, label: "Name" })
  },
  { isolation: "serializable" },
)
```

At `repeatable read` and `serializable`, PostgreSQL rejects a transaction that conflicts with a concurrent one with a [`serialization_failure` error](./errors): run the transaction again then.

A nested transaction runs at the isolation level of its transaction, which PostgreSQL sets for the whole transaction, so a nested transaction with another `isolation` rejects without running its callback.
When you pass `isolation`, do not change the level in the transaction from SQL, such as with `SET TRANSACTION`: a nested transaction is checked against the `isolation` that you passed.

## Read-only transactions

To prevent accidental writes in a transaction that only reads, such as for a report, pass `readOnly: true`.
Add `isolation: "repeatable read"` for its queries to read from one snapshot, such as to compare the fields of two forms while other transactions change them:

```ts
const fields = await db.$transaction(
  async () => ({
    form1: await db.field
      .where({ formId: formId1 })
      .orderBy("position")
      .select("position", "label"),
    form2: await db.field
      .where({ formId: formId2 })
      .orderBy("position")
      .select("position", "label"),
  }),
  { isolation: "repeatable read", readOnly: true },
)
```

A write or a query that [locks rows](./locks#locking-rows) rejects with a [`read_only_sql_transaction` error](./errors).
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
await db.$transaction(
  async () => {
    await db.$script(`
      CREATE SCHEMA tenant_3;
      CREATE TABLE form (id uuid PRIMARY KEY, name text NOT NULL);
    `)
  },
  { searchPath: ["tenant_3", "extensions"] },
)
```

The search path applies to the queries of the callback, including those of its nested transactions, until the transaction ends; a nested transaction with its own `searchPath` then restores the search path of the enclosing one.

## Lock timeout

To limit how long a query of the transaction waits for each lock, pass `lockTimeout`; see [Lock timeout](./locks#lock-timeout).

## Transactions of another library

To run queries in a transaction that another library started, such as postgres.js or another ORM, see [Interop with Other Libraries](./interop#transactions-of-another-library).
