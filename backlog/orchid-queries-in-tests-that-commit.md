# Orchid queries in tests that commit

A query of the `orchid` of `createOrchidInterop` with values rejects in a [copy of the database](../contributing/architecture/testing.md#copies-of-the-database), in `prepare` and in the test of `wrapTestWithCommits`, with `bind message supplies 0 parameters, but prepared statement "" requires 1`.
A query without values works.

The adapter passes the values of a statement under a private symbol, which only the driver of `createOrchidPostgresJsDriver` reads, while `connect` of the application returns a driver of `postgresJsDriver`, and the package exports no function that creates a compatible one.
With the internal driver in `connect`, over a client that `Adapter.configure` of `orchid-orm/postgres-js` creates, values work in `prepare`, in the test, and in a transaction of it.

- Give applications a way to create the driver of a copy from its name, through the interop that they created, with the connection options and the codecs of its pool.
- Decode a result with the parsers of the client that ran its statement.
  The executor always takes those of the client of `createOrchidInterop`, while the OIDs of the types that a database defines differ between databases.
- Refresh the codecs of the client of the template after `prepare` creates a type, as [refreshing codecs](orchid-transaction-interop.md#options-and-codec-metadata) does for the pool: an array of an enum that `prepare` creates comes as its text, such as `{ok}`, also with the internal driver.
  The client of a copy connects after `prepare`, so loading the types when it connects suffices in the tests, while `prepare` itself needs a refresh.
- Test values, JSON, and an array of an enum in `prepare`, in the test, and in a transaction of the test.
- Document it on the [page of the adapter](../docs/orm/orchid-interop.md).
- Keep the way to create the driver usable for the adapter [on Bun SQL](orchid-on-bun-sql.md), which passes values the same way.
