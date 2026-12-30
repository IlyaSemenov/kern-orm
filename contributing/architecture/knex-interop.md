# Knex interoperability

`packages/knex-interop/` is the experimental `@kern-orm/knex-interop` package, which runs the queries and transactions of Knex, and so of Objection.js, on a Kern database.
It imports Kern only through public `kern-db` entry points, and never imports Objection, which only uses the Knex instance that the application gives it.
Its entry point exports only `createKnexInterop` and its types.

It supports Knex 2.5.1 and later releases of Knex 2, and Knex 3 from 3.0.1, since 3.0.0 lacks a module that it requires.
It extends two modules that Knex does not document, `lib/dialects/postgres/index.js` and `lib/dialects/postgres/execution/pg-transaction.js`; `knex-internals.ts` describes the members that the adapter uses ([decision](../decisions/transactions/knex-adapter.md)).
A later release of Knex that changes them requires a release of the adapter.

`pg` is a peer dependency also over another driver: the adapter uses its `prepareValue`, `DatabaseError`, and `types`.

## Client

`createClientClass` of `client.ts` extends the PostgreSQL client of Knex, which keeps the builders, compilers, and events of Knex.

- `_query` runs a statement through `Database.execute`, which routes it by the ambient context, and rejects a transaction command by [`isTransactionControl`](sql.md) of `kern-db/builder` ([decision](../decisions/transactions/transaction-control-in-sql-text.md)).
- The client has no pool: a `KernConnection` stands for the connection that Knex passes with a query, and tells only the transaction of the `trx` that runs it.
  `destroy` does nothing, since the application closes the database.
- The client keeps nothing of the driver, so its statements also run in the copy of a [test that commits](testing.md), and reach `onStatement` of the database with their text parameters.
- Knex creates the client of each `trx` from the prototype of the class without its constructor, so the class must keep the database in its closure rather than in fields.
- The adapter rejects a feature that needs a connection of `pg` with the `TypeError` of `createUnsupportedError`, except `timeout` with `cancel`, which Knex itself rejects when the query is built, since `canCancelQuery` is `false`.

## Transactions

`createTransactionClass` of `transaction.ts` extends the transaction of Knex and runs it inside `Database.transaction`.
Kern sends every `BEGIN`, `COMMIT`, and savepoint; Knex keeps the `trx`, its events, the queue of nested transactions of one `trx`, and the commit or rollback after the callback.

- A query on `trx` runs in the current context when that context belongs to the transaction of `trx`, also in a nested one, whose savepoint it then runs in, as in Knex.
  In any other context, such as of an event emitter or of another transaction, it runs in the context that the transaction captured when it started, so it never runs on the pool.
  While a nested transaction is running, a query from such a context rejects by the [rule of nested levels](transactions.md) of Kern.
  Since the storage of Kern is private, the captured context holds every `AsyncLocalStorage` of the application at the start of the transaction.
  `onStatement` then sees those stores.
- A nested transaction of `trx` starts only in the current context, and rejects when that context does not belong to its transaction, also in late code of a finished nested one: the captured context would replace that of the caller for its callback, also a transaction of another database.
- A context of a nested transaction of Knex that has ended counts as that of its enclosing one, so late code there still runs queries of the outer `trx`.
- Once `commit` or `rollback` of `trx` is called, queries and transactions of the same Knex instance in its context reject, although the level of Kern accepts statements until the promise of its callback settles.
  The adapter cannot do the same for the statements of kern-orm and of another instance of `createKnexInterop`, which run in the transaction until then.
- `commit` and `rollback` of `trx` settle the promise of the callback of `Database.transaction`, and resolve only after the database has ended the transaction, as does `executionPromise`.
  `commit` wraps its value, so that a promise in it neither delays nor prevents `COMMIT`; only the result of the transaction and `executionPromise` wait for that promise.
- `rollback()` without a value must reject the callback of Kern to roll back, so it rejects it with an error of its own, which the transaction recognizes by identity and resolves.
- `readOnly: true` makes a transaction read-only, also a nested one, and `readOnly: false` is dropped, since it has no effect in Knex, while Kern rejects it inside a read-only transaction.
- A transaction without a callback rejects before any SQL, and one whose callback returns no promise and has not called `commit` or `rollback` rolls back and rejects: code after the callback would run outside its async context, so its queries without `trx` would silently run outside the transaction.
  `rejectTransactionsWithoutCallback` replaces `_transaction` of the context of the instance, of its copies of `withUserParams`, and of each `trx`, since Knex starts such a transaction with a callback of its own.
  `transaction.start` of Objection resolves a promise with `trx` in such a callback, so `trx` is a thenable while its callback runs: the promise then rejects after the rollback instead of giving `trx` away.
  The queries and `commit` of a `trx` that code kept in another way reject too.

## Values and errors

- `encodeBindings` serializes the bindings with `prepareValue` of `pg`.
  A `Buffer`, which `pg` sends in the binary format, becomes the text of a `bytea`, since Kern sends text parameters.
- `toPgResult` parses the text values by the type OIDs of the [result columns](drivers.md) and returns the fields of a result of `pg` that Knex and Objection read, with the name and type of each column, which are all that `DriverResult` has; the last column of a repeated name wins, and `rowCount` is `null` for a command without a count.
- `toPgError` converts the `QueryError` of a query or of a transaction command, such as `COMMIT`, into a `DatabaseError` of `pg`, with the fields of the native error of any built-in driver and the `QueryError` in `cause`.
  It reads only string fields of the native error, since an `Error` of Bun has numeric `line` and `column` of its own.
  An error with which a callback rejects stays as it is, and every other error stays the error of Kern.

## Tests

- `describeVersions` of `testing.ts` runs the tests beside the modules on Knex 2.5.1 with Objection 3.0.1 and on Knex 3.3.0 with Objection 4.4.6.
- The tests of values and errors compare the adapter with a native Knex instance on `pg`, over every built-in driver.
- A test of `wrapTestWithCommits` checks that concurrent transactions of Knex commit and wait for the locks of each other in the database of the test.
- `tests/shared-transaction.test.ts` runs Knex, Objection, Orchid ORM, and kern-orm in transactions that each of them starts, and in a test transaction with a migration of Orchid.
  It commits to a table of its own and reads it from another connection, so that a query that runs outside its transaction fails the test.
- The package test installs the packed adapter with Knex 2.5.1, emits consumer declarations, and executes shared transactions on Node.js.
