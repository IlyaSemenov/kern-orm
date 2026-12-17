# node-postgres

`kern-db/node-postgres` requires `pg` 8 and takes its `Pool`.
It imports only types from `pg`, which `@types/pg`, an optional peer dependency, gives consumers.
`pg` gives the severity of an error only in the language of the server, so with translated messages, the driver classifies errors by their SQLSTATE, with the [limitation](../drivers.md#errors) of `toDriverError`.

It rejects a client that cannot give values as text with `ConnectionError` whenever it gets one from the pool:

- a client of `pg.native`, which ignores `types` of a query, so it parses values;
- a client with `binary`, from the options of the pool or `pg.defaults`: it requests binary results of the statements of the extended protocol, which a query cannot turn off, and `pg` reads them as UTF-8 strings, which corrupts them.

`pg` leaves the [release and closing contracts](../drivers.md) to its users, so the driver keeps them:

- It runs a statement or a script on the pool on a client of its own rather than through `pool.query`, which closes the connection of any failed statement, such as a violated constraint.
  It keeps the connection of a statement rejected with `QueryError`, and closes it after `ConnectionError`: after `query_timeout`, the statement still runs on the connection.
- `pg` returns a client to the pool whatever its transaction, so the driver reads `getTransactionStatus()` of the client after a statement or script on the pool and on `release` of a reserved connection, and closes a connection that is not idle, rejecting a statement or script on the pool that left it in a transaction.
- `pg` rejects a statement at its `ErrorResponse`, before the `ReadyForQuery` that updates the status, so after a statement that PostgreSQL rejected, the driver waits for the status with an empty query, which runs no statement, also in a failed transaction, rather than close the connection, which would make the next statement reconnect.
  On the pool, only a script needs it: a statement of the extended protocol that PostgreSQL rejects ends the implicit transaction it ran in, while a script may have started a transaction block that its failed statement aborted.
- It runs the statements and scripts of a reserved connection one at a time by itself: `pg` queues the queries of a client, but deprecates calling `client.query` while a query runs and removes it in `pg` 9.
- It listens to `error` of the pool, and of each client from the `acquire` event of the pool to its `release` event: a connection that breaks emits `error`, also without a running query, and an `EventEmitter` throws an `error` event without a listener, which terminates the process.
  The pool emits these events while its own listener of the client is in place, so a client has no moment without a listener, also while the pool verifies it and when the messages that open a connection and report its failure come in one read.
  The pool has already removed an idle connection that breaks, and the next query on a held client rejects, so the listeners do nothing.
- Closing it rejects a new statement or connection at once and calls `pool.end()` once every statement on the pool and reserved connection has returned, including those waiting for a connection: `pool.end()` never serves the `pool.connect()` calls waiting for one.
- It gets a client before it sends a statement on the pool, so every failure to get one, including of a client that it rejects, sets `unsent` to `true`.

It listens on a client that the pool does not manage ([decision](../../decisions/drivers/listening-connections.md#a-client-of-the-pool-of-node-postgres)):

- It creates the client as the pool creates its clients, with `pool.Client`, the `Client` option or `pg.Client`, and `pool.options`, so that it connects with the credentials, TLS, `stream`, and `connectionTimeoutMillis` of the pool.
- It runs the `onConnect` hook of the pool on the client before its `LISTEN`, and fails the attempt when the hook leaves the client in a transaction, whose `LISTEN` would take effect only at its commit.
  It rejects a client that the driver rejects for statements, of `pg.native` or with `binary`, with `ConnectionError` at each attempt.
- Its `listen` throws `ListenNotSupportedError` for a pool with `verify`, which `pg` calls with a client of the pool.
- The pool emits none of its events, such as `connect`, for the listening client.
- It reports a lost connection only once the client is ready: before then, the failure rejects its first statement with its own error.
- It closes the client by destroying its socket: `end()` waits for the server to close the connection, and for the statements of a client with `pipeline`, and while connecting leaves `connect()` pending.

It sends statements and reads results as follows:

- It sends a statement with the extended protocol also without parameters, `queryMode: "extended"`, since `pg` would send it with the simple protocol, which runs several statements of one text, such as of `$query`; the extended protocol rejects them before running any.
- It sends parameters as strings and `null`, which `pg` binds as text without declared types.
- It reads rows as arrays with `types` of a query whose parser keeps every value as text, whatever parsers the client has.
- It maps each result field's `name` and `dataTypeID` to the `name` and `type` of a `DriverColumn`.
- It executes a script as a query without `values`, which `pg` sends with the simple protocol, with the same `types`, so that the parsers of the client never run on its ignored results.
- It gives only the first word of a command tag as `command`, such as `CREATE` of `CREATE TABLE`, as `pg` parses it.
