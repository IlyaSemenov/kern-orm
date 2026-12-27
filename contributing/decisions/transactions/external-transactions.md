# External transactions as a level of the coordinator

`externalTransaction` of a `Database` runs its callback in a level of the transaction coordinator over a connection whose transaction other code started and ends, such as a transaction of another library that the application keeps.
The statements of the callback join it through the async context, as they join a transaction, and its nested transactions are savepoints with their settings, locks, and isolation check.

```ts
await sql.begin(async tx => {
  await database.externalTransaction(postgresJsConnection(tx), async () => {
    await migrate(database, history)
  })
})
```

It adds a kind of level that sends no `BEGIN`, `COMMIT`, or `ROLLBACK` and never releases its connection, and a contract with the owner of the transaction that the coordinator cannot check: the transaction stays open until the promise of `externalTransaction` settles.

## Savepoints of the client

A client may fail its transaction after a failed statement that a savepoint of SQL text rolled back: postgres.js then rolls back `sql.begin` although its callback resolved.
An optional `openSavepoint` of the connection lets the nested levels of the database run in savepoints of the client, by the [rule for new operations](../drivers/new-operations-of-contracts.md).

- `postgresJsConnection` always gives it to a connection on a client of `sql.begin` or `sql.savepoint` rather than by an option: nested transactions then recover on a client of `sql.begin` as they do on a reserved connection and as `sql.savepoint` does in postgres.js, while a user would find an option only after losing changes.
- The coordinator keeps its own `SAVEPOINT` around the savepoint of the client.
  Compared with savepoints of SQL text alone, both together cost one more statement for a level that commits and two for one that rolls back.
  postgres.js leaves a savepoint whose callback resolved open in PostgreSQL, so without the `RELEASE` of the outer one, a loop of nested transactions would nest all its savepoints.
- The method returns the savepoint with `release` and `rollback` rather than takes a callback that runs in it, since an enclosing level can end a nested one while the callback of the nested one still runs.

## A driver over the transaction

A driver whose connections run statements in the transaction of its owner would need no new kind of level: `createDatabase` takes it as any driver.

- `transaction` sends `BEGIN` and `COMMIT` on a connection of the driver, which the driver would have to recognize by their text and drop, so that `COMMIT` of the database does not commit the transaction of its owner.
- A statement outside a transaction runs on the pool of a driver, which such a driver does not have: it would run in the transaction too, and `isInTransactionBlock` would answer `false` there, so that a call that chooses its statements by it, such as of the migrator, would start a session and `CREATE INDEX CONCURRENTLY` in a transaction block.

## A target of its own in the migrator

The migrator, the first consumer, could take the executor of the owner as a target and run its statements on it, without a change of `kern-db`.

- A migration takes the database of its target, with `query` of `kern-db` and its types, so the target would implement the queries of SQL text over the executor.
- The nested level of a call, with its search path that it restores, its advisory lock, and its isolation check, would be written again over the executor, apart from the levels of the coordinator that the tests of `kern-db` cover.
- Every other package on top of `kern-db` would need a target of its own.

## A database of the transaction alone

A function that creates a `Database` of the external transaction, without a pool, instead of `externalTransaction` of an existing database, would serve an application that has no database of `kern-db`, which otherwise creates one over a driver only to call `externalTransaction`.

- Every member of such a database that needs a pool would reject: statements outside the transaction, `session`, and `openSession`.
- The schemas that the application bound to its own database would not join the transaction: it would bind them again to the database of each transaction.

So `kern-db` gives both: `externalTransaction` for an application with a database, and `runInExternalTransaction`, which runs a callback with such a database, for an application without one, such as an application of Orchid ORM that applies the migrations of a package in its test transactions.

### The async context of callers of `runInExternalTransaction`

The coordinator of the database of each call has an `AsyncLocalStorage` of its own.
On Node.js 24 and later, `run` of a storage ends by setting the previous value in a new async context, which keeps the key of the storage, rather than by restoring the previous context, so 1000 sequential calls would leave 1000 keys in the context of their caller.
`runInExternalTransaction` therefore runs the call through `AsyncLocalStorage.snapshot`, which restores the context of the caller, also when calls run at once.

- `disable` of the storage after the call removes its key only from the context that is current then: on Node.js 24.5, 24.24, and 26.15, it leaves no key after sequential calls, but 4 keys when the caller starts 5 calls in a loop before awaiting them together.
- An `await` before the call would keep the keys out of the context of the caller too, but would call the callback later, while `externalTransaction` calls it before it returns.
- One storage that the databases of all calls share would leave one key, but the coordinator of each of these databases would have to find the level of its own database in it, also when calls with different databases are nested.

## The query executor of the owner as the connection

The connection could be the query executor that a library gives for its current transaction, such as `query(text, values)` of an adapter of Orchid ORM, rather than a connection by the contract of a driver.

- Such an executor serializes parameters by the types that PostgreSQL resolves for them: through the adapter of Orchid ORM 1.78.61 on postgres.js 4, the text `{"a":1}` of a parameter of `jsonb` is stored as a JSON string rather than as an object.
- It parses values by their types, such as numbers, Booleans, and JSON, while the types of `kern-db` decode text.
- It gives no command tag.

The contract of a driver leaves reaching the client of the transaction to the code that knows the library.
