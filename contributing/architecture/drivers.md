# Drivers

- **Driver** (`drivers/` of kern-db, or a custom driver): transport, pooling, and connections.
  It sends parameters as text without declared types and returns result values as text, so that types alone define how values are represented and the statement text alone determines the types of parameters.
  It returns the number of rows of the command tag beside the rows, which a mutation without `RETURNING` resolves to, and the names of the result columns, which a query of SQL text reads its fields by.
  `columns` contains readonly `DriverColumn` objects with `name` and `type`, the PostgreSQL result type OID, in the order of the values in a row, also for a result with no rows; the array is empty when the statement has no result columns.
  The driver must read OIDs from result metadata, including those of expressions and database-defined types; an array reports its array type OID, not its element type OID.
  Each object keeps its name and OID together, so they cannot get out of step ([decision](../decisions/drivers/result-type-oids.md)).
  The values remain text: the metadata lets another query builder choose its codecs and does not change decoding by Kern's types.
  A statement without a command, such as an empty text or only a comment, which PostgreSQL completes with `EmptyQueryResponse` instead of a command tag, gives `command: null`, `count: 0`, and empty `columns` and `rows`; `execute` does not reject it, since telling it apart takes parsing the SQL.
  It rejects a statement whose text holds several statements, also without parameters, before running any, as the extended protocol of PostgreSQL does.
  It also executes a script of several statements without parameters, which a statement with parameters cannot hold, since PostgreSQL takes several statements only in a query of its simple protocol; it ignores the results of a script.
  A connection runs its statements and scripts one at a time in the order of calls, so a statement sent before `COMMIT` or `ROLLBACK` completes before it.
  It rejects a statement or script with the [errors](#errors) of `driver-error.ts`: with `QueryError` when PostgreSQL rejected it, and the connection stays usable, and with `ConnectionError` after any other failure, after which the connection may be lost or in an unknown state of its transaction.
  It sets `unsent` of a `ConnectionError` only when it knows that the statement was not sent: after a failure to get a connection, after closing, and after a refusal of its client before sending.
  A reserved connection that is lost rejects every later statement on it with `ConnectionError`, also outside a transaction, so that no statement of a transaction runs outside it on a new connection, and none of a [session](transactions.md#sessions) without its settings.
  It rejects a statement or script on the pool that leaves its connection in a transaction, such as `BEGIN`, with `ConnectionError`.
  A script whose statement PostgreSQL rejected in that transaction may reject with that `QueryError` instead.
  Either way, the driver closes the connection or rolls the transaction back, so that no later statement on the pool runs in it.
  `release` returns a reserved connection to the pool once its statements complete, only when it is idle by the status of the transaction that PostgreSQL reports in `ReadyForQuery` after every statement, and closes it otherwise, which rolls back a transaction left on it.
  After a `ConnectionError`, the statement may still run or the connection may be lost, so `release` closes the connection, unless its client refused the statement without breaking the exchange of messages and still reads the status, as [postgres.js 4](drivers/postgres-js.md) does.
  The caller does not tell `release` how the statements on the connection ended, since the driver sees each of them ([decision](../decisions/drivers/release-by-driver.md)).
  It replaces an idle connection whose backend exited, such as after a restart of the server, for the next statement once the client has read that the connection closed.
  Closing a driver rejects a new statement or script on the pool and a new connection from its call with `ConnectionError`, waits for the statements already sent and for the transactions on its reserved connections to end, including those still waiting for a connection, and then closes the connections.
- `execute` of a `Database` passes its statement to the driver or connection as the same object, also in a test transaction, so that a query builder can pass fields of its own to a driver, as the [Orchid adapter](orchid-interop.md) with `postgresJsCodecs` passes the values that postgres.js serializes to the `getNativeParameters` option of the postgres.js driver; `database.test.ts` checks it.
- The drivers of kern-db prepare no statement under a name unless the caller asks for it, so that statements on the pool and in transactions work through transaction pooling, such as of PgBouncer, also where the pooler does not support named statements; `prepared-statements.test.ts` checks it.
  The contract of a driver does not require it of a custom driver.
- `isDriver` of `driver.ts` recognizes a driver by checking that its methods are functions rather than by a brand, since an application may write a driver of its own ([decision](../decisions/drivers/recognizing-drivers-and-databases.md)).
- A driver of kern-db has its own subpath so that importing `kern-db` loads no driver ([decision](../decisions/packages/database-package.md)).
  Each packaged client is an optional peer dependency of one major version.
  Bun supplies its own SQL client, with `@types/bun` as an optional peer dependency for its types.
  Supporting two major versions of a client at once takes a subpath of each.

## Errors

`QueryError` and `ConnectionError` tell a statement that PostgreSQL rejected from a failure that leaves the state of its connection unknown, such as for a retry of a violated unique constraint or of a lost connection.

- Each class recognizes an instance of another copy of `kern-db`, as [every exported error class](compatibility.md) does.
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
- Its conditions are the names of the SQLSTATE codes of PostgreSQL 19 that PL/pgSQL takes in `EXCEPTION WHEN`, in `error-condition-codes.ts`, which is generated as a whole from `errcodes.txt` of PostgreSQL, and they match as in PL/pgSQL:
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

`isForeignKeyViolation` has the same overloads and narrowing as `isUniqueViolation`, but matches both `foreign_key_violation` and `restrict_violation`: PostgreSQL 18 and newer reject a change that `RESTRICT` of a foreign key forbids with `23001`, and earlier ones with `23503`.

## Events of statements

`statement/events.ts` passes an event of each statement and script to `onStatement` of `createDatabase`, by wrapping the driver and its reserved connections, and the connection of an [external transaction](transactions.md#external-transactions), below everything that sends a statement ([decision](../decisions/drivers/statement-events.md)):

- The coordinator must take every connection from its wrapped `driver`, so that no statement misses its event.
  Without `log` and `onStatement`, the database uses the driver as it is, so a statement makes no allocation and reads no clock for the events.
- A statement that the driver rejects has an event, also one that it did not send; one that the coordinator rejects has none, and neither does a failure to get a connection for a transaction or a session, which is not a statement, or what a driver or its client sends by itself.
- The duration covers the call of the driver: the wait for a pooled connection outside a transaction and a session, and for the earlier statements of a reserved connection, but not the wait for a reserved connection, for a turn in a [test transaction](testing.md#test-transactions), or the decoding of rows.
- The kind `transaction` is that of a `TransactionStatement`, by which the coordinator starts and ends its levels; the statements of settings, advisory locks, and the check of an isolation level are of the kind `query`.
- The parameters come from the optional `getNativeParameters` of the driver, which a driver that sends other values than the text `parameters` must implement, as the postgres.js driver does with its option of the same name; the connection of an external transaction sends the text ones.
  When it throws, the event has the text parameters beside the result or error of the statement.
- The handler runs in the reaction to the promise of the driver, which keeps the async context of the call, and before the caller gets the result.
  A reserved connection returns the promise of the driver itself, since a later one would let a transaction send `COMMIT` before its `ConnectionWatch` records a failure.
  Where no `ConnectionWatch` wraps the connection, on the pool, in an external transaction, and in a database created for tests, the wrapper returns a promise of its own, since the events handle the rejection of that of the driver, and a rejection that the caller does not handle must stay unhandled.
- `callHandler` of `utils/handler.ts` calls the handler without awaiting it, and its error goes to `console.error`, as that of `onReleaseError` does, so it never reaches the statement or its transaction.
- `log: true` of `createDatabase` is a handler of its own, `logStatement` of `statement/log.ts`, which runs before `onStatement` and ignores its own failures, so that neither stops the other ([decision](../decisions/drivers/statement-events.md#log-in-the-console)).
  Its format is no contract, and colors depend on the stream that it writes to and on `NO_COLOR`.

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
From 1.0, the contract gains an operation as an optional method ([decision](../decisions/drivers/new-operations-of-contracts.md)).

## Tests of the contract

`describeDriverContract` of `kern-db/testing` declares the tests of the contract in PostgreSQL, for the drivers of kern-db and custom drivers:

- It takes the functions of a test runner, as `createTestHelpers` takes its hooks, and asserts with `node:assert/strict`, so that it runs with `node:test`, `bun:test`, and Vitest.
  The tests run it with `bun:test` for every built-in driver, with Vitest for drivers that support Node.js, and with `node:test` for postgres.js.
- It has no check of `DATABASE_URL`: the caller declares it in a block that skips it, in the way of its test runner.
- It runs on the `Database` of the database layer, with its queries of SQL text, types, and test helpers, and creates its tables as temporary tables or in test transactions, without tables of the ORM.
- It checks `unsent` of a statement, a script, and a connection after closing and of a driver of `createUnreachableDriver`, whose client cannot connect, and `unsent: false` for a statement whose connection is lost while it runs.
- With `listens: false`, it checks only that `listen` throws `ListenNotSupportedError`, so that a driver that cannot listen passes and one that lost `listen` by mistake still fails.
- It synchronizes the tests of notifications on the handlers rather than on time, with no deadline of its own, so that a driver that retries later than the default timeout of the subscription recorder passes within the timeout of the test runner.
  It does not find the listening backend, which a custom driver may run other statements on, so `packages/db/tests/listen.test.ts` checks the built-in drivers after a terminated backend and through a proxy that rejects connections or never answers, and, in a process of its own, that a subscription holds the process and that closing it lets the process exit.

## Built-in drivers

- [postgres.js](drivers/postgres-js.md): how `kern-db/postgres-js` keeps the contract over postgres.js 4, and how `postgresJsConnection` runs an external transaction on a postgres.js client; open it before changing either.
- [node-postgres](drivers/node-postgres.md): how `kern-db/node-postgres` keeps the contract over `pg` 8, which leaves releasing and closing connections to its users; open it before changing that driver.
- [Bun SQL](drivers/bun-sql.md): how `kern-db/bun-sql` keeps the contract over a Bun SQL pool, which can leave the transaction of a script open and listens by itself; open it before changing that driver.
