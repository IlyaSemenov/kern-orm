# Copying rows from a stream

`COPY ... FROM STDIN` in a transaction of kern-db, such as for restoring a backup: one transaction clears a schema, loads the rows of a dump, runs migrations, and updates records.

Until then, postgres.js can own the transaction: copy with it, and run migrations and queries of kern-orm in the same transaction by [`externalTransaction`](../docs/database/interop.md) over `postgresJsConnection`.

- It is an [optional method](../contributing/decisions/drivers/new-operations-of-contracts.md) of a connection, so that a driver without it rejects before it sends SQL.
- Test an error of the server that comes after the last chunk, an input that fails in the middle, the end of the stream before the rollback, and the use of the connection after it.
- `COPY ... TO STDOUT` and [streaming of results](execution-of-queries.md#streaming-of-results) are other protocols and separate work.
