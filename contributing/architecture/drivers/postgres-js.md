# postgres.js

`kern-db/postgres-js` requires postgres.js 4 (4.4.0 or later) and leaves to it the [release contract](../drivers.md) and waiting for the outstanding work when closing:

- It classifies errors by `severity`, which postgres.js gives in English, rather than `severity_local`, and by `constraint_name`.
- It sets `unsent` of a statement on the pool by the code of its error, since postgres.js opens the connections of its pool by itself: of the codes that postgres.js 4 gives only before it sends a statement, of a failure to open a connection, of a timeout of the queue of the pool, of an ended client, and of a statement that it refuses to build.
  `CONNECTION_CLOSED`, `CONNECTION_DESTROYED`, `QUERY_TIMEOUT`, and `PROTOCOL_ERROR` are not among them, since a statement that waits for a connection and one that postgres.js sent can both get them, nor is a SQLSTATE of the server, also of a failed start, such as `3D000`: a sent statement gets its own `FATAL` error, which a function can raise with any code.
- It leaves the release to postgres.js, which returns a released connection to the pool once its statements complete and only when `ReadyForQuery` reports it idle, and closes one left in a transaction.
  postgres.js has closed a lost connection, and settles every other failed statement, such as one that it refuses to send, at the `ReadyForQuery` that follows it, so the status it reads is current.
- It leaves a statement on the pool that leaves a transaction open to postgres.js, which rejects it with `UNSAFE_TRANSACTION`, a `ConnectionError`, and rolls the transaction back, with the statements sent on the connection after it.
  postgres.js runs the pool of a client with `max: 1` as one session and lets such a statement through, so the transaction stays open for the next statements on the pool; the driver cannot tell, since postgres.js gives no status of a connection of its pool.
- Closing it rejects a new statement, script, or connection by itself and calls `sql.end()` at once: `sql.end()` ends the pool only after a few microtasks, and the pool queues and runs a statement sent before then.
  `sql.end()` waits for the reserved connections to be released and for the statements already sent to the pool, and gives the pending `sql.reserve()` calls a connection first.
- It reuses the client's `columns` metadata, whose `name` and `type` fields already match `DriverColumn`; consumers must treat it as readonly, and additional client fields are outside the driver contract.
- It sends every text parameter, including `null`, with OID 705 (`unknown`), whose default serializer of postgres.js keeps the text, instead of serializing it by the type PostgreSQL describes, and reads the bytes of text-format results through `.raw()` instead of parsing them.
- It converts each raw row to text as it arrives through `.forEach()` so that the driver retains only the text rows ([decision](../../decisions/drivers/postgres-js-row-conversion.md)).
- Its `getNativeParameters` option returns, for a statement, values that it sends instead of the text parameters, as postgres.js takes them from its own queries: postgres.js serializes each with the serializers of the client by the type that PostgreSQL resolves for its parameter on the connection that runs the statement ([decision](../../decisions/drivers/native-parameters.md)).
  A value that postgres.js fails to serialize gives an error without a SQLSTATE, which the driver classifies as `ConnectionError`.
  When it returns `undefined`, the driver sends the text parameters.
  The driver chooses the parameter conversion once at creation.
- It sends a statement with the extended protocol also without parameters, `simple: false` of `unsafe`, since postgres.js would send it with the simple protocol, which runs several statements of one text, such as of `$query`; the extended protocol rejects them before running any.
- It executes a script with `.simple()` of `unsafe` without parameters, and reads its results through `.raw()`, so that the parsers of the client never run on them.
- It throws a `TypeError` at creation for a client with `transform.column.from` or `transform.row.from`, such as of `postgres.camel`: postgres.js applies them also to the results of `.raw()`, which would rename the result columns that kern-db reads values by, or replace the rows.
  It accepts a client with `transform.value.from`, which postgres.js skips for `.raw()`.
- It listens on a client of its own, which it creates for each session with the imported `postgres` from `sql.options`, as postgres.js creates the client of its own `sql.listen`, rather than through `sql.listen` ([decision](../../decisions/drivers/listening-connections.md)):
  - postgres.js takes options that it parsed as they are, by their `shared` field, so the client connects with the hosts, credentials, TLS, and parameters of `sql`;
  - it neither fetches types nor takes the types of `sql`, which postgres.js would fail to resolve by name without fetching them;
  - it keeps the parameters that the server reports apart from `sql.parameters`, which describe the sessions of the pool, such as a `TimeZone` that a statement set, and calls no `onparameter` of `sql`;
  - it has one connection, so that its `LISTEN` and `UNLISTEN` run on the connection that receives the notifications, and neither `idle_timeout` nor `max_lifetime`, which would end it while it listens;
  - it creates no client of logical replication (`no_subscribe`);
  - its sockets hold the process also when `sql` has `unref_sockets`;
  - it ends with `end({ timeout: 0 })`, which aborts a connection attempt except a TLS handshake, which ends at `connect_timeout` of `sql`, or with no time limit when it is disabled;
  - postgres.js reports a lost connection without its cause, and retries a failed connection of the codes `CONNECTION_CLOSED` and `53300` within `connect_timeout` before the `LISTEN` fails.
- Its `listen` throws `ListenNotSupportedError` for a client of another copy of postgres.js than the one it imports, which it tells by `sql.PostgresError`: another version may read the options otherwise, such as the authentication of `require_auth`.

`postgresJsConnection` creates the connection of an [external transaction](../transactions.md#external-transactions) over the postgres.js client of that transaction: the client that `sql.begin` or `sql.savepoint` passes to its callback, or a reserved connection after its `BEGIN`.

- It runs statements and scripts on that client as the driver without `getNativeParameters` runs them on a reserved connection, with the same text parameters, results, and errors, so a library that keeps its transactions in postgres.js shares them by passing the client of its current transaction.
- While a savepoint of `sql.savepoint` runs, a connection must be created over the client of that savepoint, the innermost scope that is running: postgres.js also runs the statements of the client of an enclosing scope there, but remembers a failed statement on the client that sent it, so a failure that the savepoint rolled back would still roll back the enclosing scope.
- It throws a `TypeError` for a client that has neither `savepoint` of the client of a transaction nor `release` of a reserved connection, such as the client of the pool, whose statements would run outside the transaction.
- The client of a transaction gives no options, so its transforms of column names and rows go unchecked: the client must have none.
- postgres.js remembers a statement that failed on the client of `sql.begin` or `sql.savepoint` and, when the callback of that scope resolves without having rolled the scope back with `rollback` of its client, rolls the scope back and rejects with the error of the statement, also when a savepoint of SQL text rolled the statement back; a reserved connection has no such rule.
  So `openSavepoint` of a connection on such a client opens a savepoint of `sql.savepoint` for a nested level of the database.
  The client of the savepoint remembers the failed statements of the level, so they do not count against the enclosing client once the level has rolled back.
  The callback of `sql.savepoint` waits until the coordinator ends the savepoint; `release` then rejects when a statement on its client has failed, also one whose error was caught.
