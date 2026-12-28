# Nested transactions in transactions of Orchid

A nested transaction of the database in [`runInOrchidTransaction`](../contributing/architecture/orchid-interop.md#external-transactions-of-a-native-instance) that rolls a failed statement back still fails the scope of Orchid, a transaction or a savepoint, whose client ran the statement, since its connection has no `openSavepoint`, unlike that of [`postgresJsConnection`](../contributing/architecture/drivers/postgres-js.md).

- Open the savepoint on the client of the current scope of Orchid, and record only the failures of statements on the client of the scope that runs the call.
- Decide how queries of Orchid inside such a nested transaction run: Orchid sends them on the client of its own scope, so a failed one would still fail that scope.
