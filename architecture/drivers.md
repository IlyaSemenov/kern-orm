# Drivers

- **Driver** (`drivers/` of kern-db, or a custom driver): transport, pooling, and connections.
  It sends parameters as text without declared types and returns result values as text, so that types alone define how values are represented and the statement text alone determines the types of parameters.
  It returns the number of rows of the command tag beside the rows, which a mutation without `RETURNING` resolves to, and the names of the result columns, which a query of SQL text reads its fields by.
  `columns` contains readonly `DriverColumn` objects with `name` and `type`, the PostgreSQL result type OID, in the order of the values in a row, also for a result with no rows; the array is empty when the statement has no result columns.
  The driver must read OIDs from result metadata, including those of expressions and database-defined types; an array reports its array type OID, not its element type OID.
  Each object keeps its name and OID together, so they cannot get out of step ([decision](../decisions/drivers/result-type-oids.md)).
  The values remain text: the metadata lets another query builder choose its codecs and does not change decoding by Kern's types.
  A statement without a command, such as an empty text or only a comment, which PostgreSQL completes with `EmptyQueryResponse` instead of a command tag, gives `command: null`, `count: 0`, and empty `columns` and `rows`; `execute` does not reject it, since telling it apart takes parsing the SQL.
  It also executes a script of several statements without parameters, which a statement with parameters cannot hold, since PostgreSQL takes several statements only in a query of its simple protocol; it ignores the results of a script.
  A connection runs its statements and scripts one at a time in the order of calls, so a statement sent before `COMMIT` or `ROLLBACK` completes before it.
  It may run a statement whose `prepare` is `true` as a prepared statement of its connection, which later statements of the same text on the connection reuse; the flag is a hint that a driver may ignore, so that code that marks a statement runs on every driver ([decision](../decisions/drivers/prepared-statements-as-a-hint.md)).
  A prepared statement gives the results and errors of an unprepared one: the driver prepares it again when PostgreSQL no longer has it or rejects its cached plan because the types of its result columns changed, and, outside a transaction, runs it again when PostgreSQL rejected it so before running it; in a transaction, which the rejection aborts, the statement rejects with that `QueryError`.
  It rejects a statement or script with the [errors](#errors) of `driver-error.ts`: with `QueryError` when PostgreSQL rejected it, and the connection stays usable, and with `ConnectionError` after any other failure, after which the connection may be lost or in an unknown state of its transaction.
  It sets `unsent` of a `ConnectionError` only when it knows that the statement was not sent: after a failure to get a connection, after closing, and after a refusal of its client before sending.
  A reserved connection that is lost rejects every later statement on it with `ConnectionError`, also outside a transaction, so that no statement of a transaction runs outside it on a new connection, and none of a [session](transactions.md#sessions) without its settings.
  It rejects a statement or script on the pool that leaves its connection in a transaction, such as `BEGIN`, with `ConnectionError`.
  A script whose statement PostgreSQL rejected in that transaction may reject with that `QueryError` instead.
  Either way, the driver closes the connection or rolls the transaction back, so that no later statement on the pool runs in it.
  `release` returns a reserved connection to the pool once its statements complete, only when it is idle by the status of the transaction that PostgreSQL reports in `ReadyForQuery` after every statement, and closes it otherwise, which rolls back a transaction left on it.
  After a `ConnectionError`, the statement may still run or the connection may be lost, so `release` closes the connection, unless its client refused the statement without breaking the exchange of messages and still reads the status, as postgres.js 4 does.
  The caller does not tell `release` how the statements on the connection ended, since the driver sees each of them ([decision](../decisions/drivers/release-by-driver.md)).
  It replaces an idle connection whose backend exited, such as after a restart of the server, for the next statement once the client has read that the connection closed.
  Closing a driver rejects a new statement or script on the pool and a new connection from its call with `ConnectionError`, waits for the statements already sent and for the transactions on its reserved connections to end, including those still waiting for a connection, and then closes the connections.
- `execute` of a `Database` passes its statement to the driver or connection as the same object, also in a test transaction, so that a query builder can pass fields of its own to a driver, as the [Orchid adapter](orchid-interop.md) passes the values that postgres.js serializes to the `getNativeParameters` option of the postgres.js driver; `database.test.ts` checks it.
- `isDriver` of `driver.ts` recognizes a driver by checking that its methods are functions rather than by a brand, since an application may write a driver of its own ([decision](../decisions/drivers/recognizing-drivers-and-databases.md)).
- A driver of kern-db has its own subpath so that importing `kern-db` loads no driver ([decision](../decisions/packages/database-package.md)).
  Each packaged client is an optional peer dependency of one major version.
  Bun supplies its own SQL client, with `@types/bun` as an optional peer dependency for its types.
  Supporting two major versions of a client at once takes a subpath of each.

## Errors

`QueryError` and `ConnectionError` tell a statement that PostgreSQL rejected from a failure that leaves the state of its connection unknown, such as for a retry of a violated unique constraint or of a lost connection.

- Each class recognizes an instance of another copy of `kern-db` by a brand of `Symbol.for`, which its constructor sets as a property that is not enumerable, and which `Symbol.hasInstance` of the class checks; a subclass checks the prototype chain ([decision](../decisions/drivers/error-recognition.md)).
  The declarations of the classes do not name the brand.
- A driver rejects with them a statement, a script, and a failure to get a connection, which is a `ConnectionError` whose `unsent` is `true` whatever its fields, such as a translated `FATAL` of a missing database.
  The coordinator passes them as they are, directly, as the `error` or `suppressed` of a `SuppressedError`, or as the `cause` of the [`TransactionConnectionError`](transactions.md#connection-failures) of a transaction whose connection failed; its other errors are plain errors.
- `unsent` of `ConnectionError` is a plain field rather than a subclass, so that a `TransactionConnectionError` of phase `begin` stays a `TransactionConnectionError`, and an error of another copy of `kern-db` without it reads as possibly sent.
- `toDriverError` classifies an error of a client by the fields of the PostgreSQL error it carries, for the drivers of kern-db and custom drivers:
  - an error that is already classified, also by another copy of `kern-db`, returns as it is;
  - a `ConnectionError` gets `unsent` of the fields, which the caller passes when it knows that the statement was not sent, and a `QueryError` ignores it;
  - an error without a severity is a `ConnectionError`: every error of the server has one, and an error of a client may have a code of five letters, such as `EPIPE`;
  - an error without a SQLSTATE of five digits or uppercase letters is a `ConnectionError`;
  - severity `ERROR` gives `QueryError`, and `FATAL` and `PANIC` give `ConnectionError`;
  - another severity, which is translated, gives `ConnectionError` for the SQLSTATE classes `08`, `28`, `57P`, and `XX` and the codes `25P03` and `25P04`, which end the session, and `QueryError` for the other codes.
- The SQLSTATE of a translated severity only approximates it: an error that ends the session with a code that a statement also gets, such as `40001` of a conflict with recovery on a replica, gives `QueryError`, and the next statement on the connection gives `ConnectionError`.
  Giving `ConnectionError` for every translated severity instead would reject a violated constraint with it, which a retry of `23505` needs as `QueryError`.

`isQueryError` of `error-condition.ts` tells a `QueryError` by the name of its condition, such as `unique_violation`, rather than by its SQLSTATE, and takes no constraint: a check of the constraint compares `constraint` of the error ([decision](../decisions/drivers/error-conditions.md)):

- It recognizes the error by `instanceof QueryError`, so also a `QueryError` of another copy of `kern-db`, and reads only `code`, which a `QueryError` of every version has; an error of a client with a `code` does not match.
- Its conditions are the names of the SQLSTATE codes of PostgreSQL 18 that PL/pgSQL takes in `EXCEPTION WHEN`, in `error-condition-codes.ts`, which is generated as a whole from `errcodes.txt` of PostgreSQL, and they match as in PL/pgSQL:
  - a name matches each of its codes, and a few names have two, such as `null_value_not_allowed`;
  - the condition of a class, whose code ends in `000`, matches every code of the class, also one that the table lacks, such as of a later version of PostgreSQL.
- It narrows `code` of the error to the codes of the condition rather than only the error to `QueryError`, so that a `QueryError` where the check fails stays one rather than `never`.
- An error that ends the session, such as of `admin_shutdown`, is a `ConnectionError`, which matches no condition.

`isUniqueViolation`, a shortcut of `unique_violation` ([decision](../decisions/drivers/error-conditions.md)), tells a `QueryError` of the code `23505`, and of the name of the violated constraint when it gets one, which is also the name of a unique index that is not a constraint:

- Its overload without a name, which narrows to the exported type `UniqueViolation`, comes last, so that `recover` of a query takes `isUniqueViolation` itself as a type predicate: TypeScript infers from the last overload.
- It compares the code rather than calls `isQueryError`, so that a bundle that calls only `isUniqueViolation` leaves out the table of the conditions.
- It narrows `constraint` of the error to the type of its argument, so that a unique violation where a check of another constraint fails stays one rather than `never`.
  It requires a constraint of type `string`, without `undefined`, which a check would ignore while its type narrows `constraint`.
  The failed check of a name that is not a single literal, of type `string` or a union of literals, narrows to `never` an error whose `constraint` an enclosing check narrowed to a type within that of the name.
  For example, after a check of `"a"`, a check of a name of type `"a" | "b"` fails when the name is `"b"`, but its false branch is `never`.

## Notifications

`listen` of a driver subscribes to the notifications of a PostgreSQL channel, such as for a worker that waits for a job, and is required, so that a wrapper of a driver cannot drop it silently: a driver that cannot listen, such as a double of a test, must throw `ListenNotSupportedError` from it, which a consumer that can poll without notifications catches, apart from the `TypeError` of an invalid channel.

- The subscriptions of a driver share one connection outside the pool and its `max`, which the first subscription opens and the last one closes; a statement on the pool never waits for it.
- `listen` returns the subscription at once, also while the server is unreachable.
  It throws a `TypeError` for a channel that is empty, contains NUL, has an unpaired surrogate, or exceeds 63 bytes when each character other than ASCII counts 4, the most that a server encoding takes, so that PostgreSQL never truncates an accepted name; and `ConnectionError` with `unsent` once the driver is closing.
  The channel is quoted, so it matches the text that `pg_notify` takes exactly.
- `onListening` runs each time the subscription takes effect: after its `LISTEN`, after each reconnection, and when it joins a channel that the connection listens to, so that the caller reads what was committed before it or while the connection was lost.
  A subscription that joins while an `UNLISTEN` of its channel runs takes effect at the `LISTEN` that follows it.
  The contract allows a driver to run it again without a change; the drivers of postgres.js and node-postgres run it once per connection.
- `onNotification` gets each notification of the channel while the subscription is in effect, with its payload as text, `""` for none.
  A notification that comes while an `UNLISTEN` of its channel runs belongs to subscriptions that ended and is dropped; one that comes while its `LISTEN` runs is delivered, since PostgreSQL may send it in the same read before it completes the `LISTEN`.
- `onError` gets a `ConnectionError` or `QueryError` of each failed attempt to connect or `LISTEN`, and a `ConnectionError` of a lost connection, that the driver observes, and what `onNotification` or `onListening` of the same subscription throws or rejects with; what `onError` throws or rejects with is ignored, so that a handler never reaches another subscription or the client.
- While a subscription is open, the driver retries a failed connection or `LISTEN` after a delay and listens again after a lost connection; the retries that kern-db schedules, of the listener of postgres.js and node-postgres and of a first `LISTEN` of Bun SQL, wait a delay that doubles from 250-500 ms to 15-30 s with jitter.
- `close` of a subscription is idempotent and stops its handlers at once, also from inside one of them and while its first `LISTEN` runs; `Symbol.dispose` closes it as `close`, so that `using` declares it.
- `close` of the driver stops every subscription at once and resolves once the clients of the listening connections ended, also those that a closed subscription started to end, without waiting for a connection attempt that a client cannot abort.
- While a subscription is open, the listener holds the process; after the last subscription or the driver closes, it does not, except for a connection attempt or a first `LISTEN` that its client cannot abort, until it ends, with no time limit when the client has no timeout for it.

The listeners of `listener/` implement `listen` of the drivers in one of two ways, over the checks of `listener/listener.ts` and the calls of the handlers of `listener/handlers.ts`, which keep a failed handler from reaching another subscription.
In a configuration that cannot listen, a driver takes the listener of `createUnsupportedListener`, whose `listen` throws `ListenNotSupportedError`.

`createSessionListener` of `listener/session-listener.ts` owns the listening connection of the drivers of postgres.js and node-postgres, a session of the driver, which it alone runs statements on:

- After every change, it brings the session to the wanted channels one statement at a time: `LISTEN` of each wanted channel that the session does not listen to, and `UNLISTEN` of each channel without subscriptions, which leaves the channel at once, so that a late `UNLISTEN` never ends a newer subscription.
  With no subscription, it closes the session.
- A lost session, a `ConnectionError` of its statement, and a `QueryError` of `UNLISTEN`, after which the session may listen to a channel without subscriptions, end the session, and one reconnection follows after the delay.
  A `QueryError` of `LISTEN` keeps the other channels of the session and retries the channel after the delay.
- It ignores the events and statements of a session that it ended, so that a late event never reaches the subscriptions of another session.
- It schedules a reconnection before it reports the error, so that an `onError` that subscribes again waits for it.

`createRegistrationListener` of `listener/registration-listener.ts` adapts a client that listens and reconnects by itself, Bun SQL, with a registration of the client for each subscription: it retries a failed first `LISTEN` after the delay, and removes a registration that resolves after its subscription closed.

## Compatibility

A custom driver relies on the contract of `driver.ts`, and on `QueryError`, `ConnectionError`, and `toDriverError` of `driver-error.ts`, which it imports from `kern-db` at runtime ([decision](../decisions/drivers/error-classes-of-kern-db.md)).

## Tests of the contract

`describeDriverContract` of `kern-db/testing` declares the tests of the contract in PostgreSQL, for the drivers of kern-db and custom drivers:

- It takes the functions of a test runner, as `createTestHelpers` takes its hooks, and asserts with `node:assert/strict`, so that it runs with `node:test`, `bun:test`, and Vitest.
  The tests run it with `bun:test` for every built-in driver, with Vitest for drivers that support Node.js, and with `node:test` for postgres.js against the packed packages.
- It has no check of `DATABASE_URL`: the caller declares it in a block that skips it, in the way of its test runner.
- It runs on the `Database` of the database layer, with its queries of SQL text, types, and test helpers, and creates its tables as temporary tables or in test transactions, without tables of the ORM.
- It checks `unsent` of a statement, a script, and a connection after closing and of a driver of `createUnreachableDriver`, whose client cannot connect, and `unsent: false` for a statement whose connection is lost while it runs.
- With `listens: false`, it checks only that `listen` throws `ListenNotSupportedError`, so that a driver that cannot listen passes and one that lost `listen` by mistake still fails.
- It synchronizes the tests of notifications on the handlers rather than on time, with no deadline of its own, so that a driver that retries later than the default timeout of the subscription recorder passes within the timeout of the test runner.
  It does not find the listening backend, which a custom driver may run other statements on, so `packages/db/tests/listen.test.ts` checks the built-in drivers after a terminated backend and through a proxy that rejects connections or never answers, and the [package test](testing.md#package-test) checks that a subscription holds the process and that closing it lets the process exit, under Node.js and Bun.

## postgres.js

`kern-db/postgres-js` requires postgres.js 4 and leaves to it the release contract and waiting for the outstanding work when closing:

- It classifies errors by `severity`, which postgres.js gives in English, rather than `severity_local`, and by `constraint_name`.
- It sets `unsent` of a statement on the pool by the code of its error, since postgres.js opens the connections of its pool by itself: of the codes that postgres.js 4 gives only before it sends a statement, of a failure to open a connection, of a timeout of the queue of the pool, of an ended client, and of a statement that it refuses to build.
  `CONNECTION_CLOSED` and `CONNECTION_DESTROYED` are not among them, since postgres.js gives them both to a statement that waits for a connection and to one that it sent, nor is a SQLSTATE of the server, also of a failed start, such as `3D000`: a sent statement gets its own `FATAL` error, which a function can raise with any code.
- It leaves the release to postgres.js, which returns a released connection to the pool once its statements complete and only when `ReadyForQuery` reports it idle, and closes one left in a transaction.
  postgres.js has closed a lost connection, and settles every other failed statement, such as one that it refuses to send, at the `ReadyForQuery` that follows it, so the status it reads is current.
- It leaves a statement on the pool that leaves a transaction open to postgres.js, which rejects it with `UNSAFE_TRANSACTION`, a `ConnectionError`, and rolls the transaction back, with the statements sent on the connection after it.
  postgres.js runs the pool of a client with `max: 1` as one session and lets such a statement through, so the transaction stays open for the next statements on the pool; the driver cannot tell, since postgres.js gives no status of a connection of its pool.
- Closing it rejects a new statement, script, or connection by itself and calls `sql.end()` at once: `sql.end()` ends the pool only after a few microtasks, and the pool queues and runs a statement sent before then.
  `sql.end()` waits for the reserved connections to be released and for the statements already sent to the pool, and gives the pending `sql.reserve()` calls a connection first.
- It reuses the client's `columns` metadata, whose `name` and `type` fields already match `DriverColumn`; consumers must treat it as readonly, and additional client fields are outside the driver contract.
- It sends every text parameter, including `null`, with OID 705 (`unknown`), whose default serializer of postgres.js keeps the text, instead of serializing it by the type PostgreSQL describes, and reads the bytes of text-format results through `.raw()` instead of parsing them.
- It converts each raw row to text as it arrives through `.forEach()` so that the driver retains only the text rows ([decision](../decisions/drivers/postgres-js-row-conversion.md)).
- Its `getNativeParameters` option returns, for a statement, values that it sends instead of the text parameters, as postgres.js takes them from its own queries: postgres.js serializes each with the serializers of the client by the type that PostgreSQL resolves for its parameter on the connection that runs the statement ([decision](../decisions/drivers/native-parameters.md)).
  A value that postgres.js fails to serialize gives an error without a SQLSTATE, which the driver classifies as `ConnectionError`.
  When it returns `undefined`, the driver sends the text parameters.
  The driver chooses the parameter conversion once at creation.
- It sends a statement with the extended protocol also without parameters, `simple: false` of `unsafe`, since postgres.js would send it with the simple protocol, which runs several statements of one text, such as of `$query`; the extended protocol rejects them before running any.
- It passes `prepare: true` to `unsafe` for a statement whose `prepare` is `true`, and leaves its prepared statements to postgres.js, which keeps the [contract](#drivers) of a prepared statement:
  - postgres.js prepares the statement only on a client with its default `prepare: true`, so a client with `prepare: false` runs every statement unprepared, such as behind a pooler without prepared statements;
  - it keeps at most 1000 prepared statements on each connection and closes the least recently used one;
  - it runs a statement again unprepared on an idle connection, outside a transaction, when PostgreSQL rejected it before binding its parameters, such as one that PostgreSQL no longer has or whose plan changed its result types, and prepares it again at its next run.
- It executes a script with `.simple()` of `unsafe` without parameters, and reads its results through `.raw()`, so that the parsers of the client never run on them.
- It throws a `TypeError` at creation for a client with `transform.column.from` or `transform.row.from`, such as of `postgres.camel`: postgres.js applies them also to the results of `.raw()`, which would rename the result columns that kern-db reads values by, or replace the rows.
  It accepts a client with `transform.value.from`, which postgres.js skips for `.raw()`.
- It listens on a client of its own, which it creates for each session with the imported `postgres` from `sql.options`, as postgres.js creates the client of its own `sql.listen`, rather than through `sql.listen` ([decision](../decisions/drivers/listening-connections.md)):
  - postgres.js takes options that it parsed as they are, by their `shared` field, so the client connects with the hosts, credentials, TLS, and parameters of `sql`;
  - it neither fetches types nor takes the types of `sql`, which postgres.js would fail to resolve by name without fetching them;
  - it keeps the parameters that the server reports apart from `sql.parameters`, which describe the sessions of the pool, such as a `TimeZone` that a statement set, and calls no `onparameter` of `sql`;
  - it has one connection, so that its `LISTEN` and `UNLISTEN` run on the connection that receives the notifications, and neither `idle_timeout` nor `max_lifetime`, which would end it while it listens;
  - it creates no client of logical replication (`no_subscribe`);
  - its sockets hold the process also when `sql` has `unref_sockets`;
  - it ends with `end({ timeout: 0 })`, which aborts a connection attempt except a TLS handshake, which ends at `connect_timeout` of `sql`, or with no time limit when it is disabled;
  - postgres.js reports a lost connection without its cause, and retries a failed connection of the codes `CONNECTION_CLOSED` and `53300` within `connect_timeout` before the `LISTEN` fails.
- Its `listen` throws `ListenNotSupportedError` for a client of another copy of postgres.js than the one it imports, which it tells by `sql.PostgresError`: another version may read the options otherwise, such as the authentication of `require_auth`.

`postgresJsConnection` creates the connection of an [external transaction](transactions.md#external-transactions) over the postgres.js client of that transaction: the client that `sql.begin` or `sql.savepoint` passes to its callback, or a reserved connection after its `BEGIN`.

- It runs statements and scripts on that client as the driver without `getNativeParameters` runs them on a reserved connection, with the same text parameters, results, and errors, so a library that keeps its transactions in postgres.js shares them by passing the client of its current transaction.
- While a savepoint of `sql.savepoint` runs, a connection must be created over the client of that savepoint, the innermost scope that is running: postgres.js also runs the statements of the client of an enclosing scope there, but remembers a failed statement on the client that sent it, so a failure that the savepoint rolled back would still roll back the enclosing scope.
- It throws a `TypeError` for a client that has neither `savepoint` of the client of a transaction nor `release` of a reserved connection, such as the client of the pool, whose statements would run outside the transaction.
- The client of a transaction gives no options, so its transforms of column names and rows go unchecked: the client must have none.
- postgres.js remembers a statement that failed on the client of `sql.begin` or `sql.savepoint` and, when the callback of that scope resolves without having rolled the scope back with `rollback` of its client, rolls the scope back and rejects with the error of the statement, also when a savepoint of SQL text, such as of a nested level of the database, rolled the statement back.
  So an external transaction on such a client commits only when none of its statements failed; a reserved connection has no such rule.

## node-postgres

`kern-db/node-postgres` requires `pg` 8 and takes its `Pool`.
It imports only types from `pg`, which `@types/pg`, an optional peer dependency, gives consumers.
`pg` gives the severity of an error only in the language of the server, so with translated messages, the driver classifies errors by their SQLSTATE, with the [limitation](#errors) of `toDriverError`.

It rejects a client that cannot give values as text with `ConnectionError` whenever it gets one from the pool:

- a client of `pg.native`, which ignores `types` of a query, so it parses values;
- a client with `binary`, from the options of the pool or `pg.defaults`: it requests binary results of the statements of the extended protocol, which a query cannot turn off, and `pg` reads them as UTF-8 strings, which corrupts them.

`pg` leaves the release and closing contracts to its users, so the driver keeps them:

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

It listens on a client that the pool does not manage ([decision](../decisions/drivers/listening-connections.md#a-client-of-the-pool-of-node-postgres)):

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
- It runs a statement whose `prepare` is `true` unprepared: `pg` keeps the prepared statements of a client without a bound, and neither prepares a statement again nor retries it when PostgreSQL rejects its plan ([backlog](../backlog/prepared-statements-of-node-postgres.md)).

## Bun SQL

`bunSqlDriver` takes a Bun SQL PostgreSQL pool on Bun 1.4.4 or newer, whose results expose PostgreSQL result column names and type OIDs even when there are no rows.
It requires `prepare: false` for [text results](../decisions/drivers/bun-sql-results.md).
It requires original result column names because Bun applies its column transform to raw result metadata.
It sends text parameters with `unsafe` and wraps a parameterless `unsafe` fragment in a tagged query to use the extended protocol even without parameters.
It runs a statement whose `prepare` is `true` unprepared, since Bun SQL prepares statements only for a whole client.
Scripts use the simple protocol.

The driver reserves a connection even for a single pooled operation so that it can detect a transaction left open.
Bun can allow a pooled script to leave an explicit transaction open, and `release()` discards such a connection without telling its caller.
A single statement that starts a block from idle is identified by its server command tag.
For a successful script with a `BEGIN` or `START TRANSACTION` tag, the driver probes the reserved connection with a savepoint, since `COMMIT AND CHAIN` has the same tag as `COMMIT`.
SQLSTATE `25P01` means the script ended outside a block and can appear in the server log for a successful script.
When the probe succeeds, the driver closes the connection and rejects the script.
Bun checks the server's transaction status on release, including after a rejected statement.

The driver classifies server errors by Bun's `severity` and `errno`, which carries the PostgreSQL SQLSTATE.
If returning a pooled connection fails after a successful operation, the driver reports a `ConnectionError`.
If the operation also failed, its original error takes precedence.
The driver serializes operations of a reservation so that it can reject queued statements after a connection failure.
It closes a broken connection and counts pending reservations so that closing the pool drains them.

Its `listen` registers each subscription with `sql.listen`, the only access of Bun SQL to notifications, which listens on a connection of its own and reconnects by itself:

- Bun retries the `LISTEN` of a lost connection on its own schedule and gives no failure of these attempts to the application, so of the failures to connect and `LISTEN`, `onError` gets only those of a first `LISTEN`.
- `sql.listen` resolves before it gives `unlisten`, so a closed subscription releases a pending first `LISTEN` only when it completes or the driver closes, whose `sql.close()` ends a pending connection attempt.
- Bun may run `onListening` of a subscription that joins while it listens to the channel again.
