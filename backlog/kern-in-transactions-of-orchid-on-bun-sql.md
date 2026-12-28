# Kern in transactions of Orchid on Bun SQL

`runInOrchidTransaction` for a native instance of `orchid-orm/bun`, which keeps its pool and its transactions.
The [adapter on Bun SQL](orchid-on-bun-sql.md), where Kern owns the transactions, does not need it.

A prototype ran Kern in an [external transaction](../contributing/architecture/transactions.md#external-transactions) over the reserved connection of the current transaction of Orchid ORM 1.78.61 (pqb 0.73.50), also in its `testTransaction`, and applied migrations there.

- It read `client` from the private state of the adapter of Orchid, and sent its statements through the private queue `__lock` of that client, which orders single statements.
- Add a function to kern-db that creates an `ExternalConnection` over a reserved connection of Bun SQL, as `postgresJsConnection` does for postgres.js.
  It must reject a client without `prepare: false`, whose raw results may be binary.
- It ran the callback in a savepoint, whose `RELEASE` rejects with `25P02` in an aborted transaction, so that the caller learned of a statement error that the callback caught, since `$transaction` of that version resolved then.
  `$transaction` of Orchid ORM 1.79.1 [rejects when PostgreSQL did not commit](../contributing/comparison/transactions.md#a-transaction-that-postgresql-does-not-commit), so decide first whether the savepoint is still needed.

Design the ownership of the connection before promising this scope, since a queue of statements does not isolate the savepoint:

- A write that Orchid sends outside the callback while it runs falls into the savepoint, and is lost without an error of its own when the callback fails.
- A savepoint of Orchid that overlaps with the callback, rather than contains it or runs inside it, can roll back the savepoint of the callback or abort the transaction.
- A call in a nested `$transaction` of Orchid inside the callback was rejected as overlapping, although it is nested correctly.
- `afterCommit` of the connection can add the callbacks to the hooks of Orchid, as [on postgres.js](../contributing/architecture/orchid-interop.md#external-transactions-of-a-native-instance).
