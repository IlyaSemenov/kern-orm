# Orchid interoperability

`packages/orchid-interop/` is the experimental `@kern-orm/orchid-interop` package for Orchid ORM 1.x (1.79.3 or later) and postgres.js 4 (4.4.0 or later).
It relies on implementation details of Orchid, so a release of Orchid that changes them requires a release of the adapter ([decision](../decisions/transactions/orchid-adapter.md)).
It was tested with Orchid ORM 1.79.3 (pqb 0.73.63).
It imports Kern only through public `kern-db` entry points and keeps its version-specific transport, codecs, and Orchid state bridge outside the database and ORM packages.
Its main entry point exports only `createOrchidInterop`, `runInOrchidTransaction`, and their types; the driver, the executor, and `createOrchidDb` are internal.
The entry points `codecs/postgres-js` and `codecs/node-postgres` export the factories of [codecs](#execution-and-codecs) and their types; only the latter imports `pg`, an optional peer dependency.
It imports Orchid only through the entry points of `orchid-orm`, and derives the types of Orchid's transaction state, which `orchid-orm` does not export, from its `Adapter` in `orchid-types.ts`, so that pqb comes in the version that the installed Orchid ORM requires.

## Setup and ownership

`createOrchidInterop(options)` configures one postgres.js client through Orchid's `PostgresJsAdapter`, creates a Kern database with the postgres.js driver of kern-db over that client, and returns that database and `createOrchid(tables, options)`, which creates an Orchid instance over it.
It connects before it returns, so that the initialization fails when the database is unreachable.
A failed initialization closes the client; when closing fails too, it rejects with a `SuppressedError` whose `error` is the error of closing and `suppressed` the error of the initialization, as [transactions](transactions.md) keep an earlier error.
Each instance has its own bridge and async storage, so its `schema` and `log` scopes do not reach the others, while the database, which owns the transactions and the after-commit callbacks, is common to all.
Only the database closes the pool: `$close` of an instance rejects, since other instances may use the pool.
`connectToDatabase` of the result configures another client with the same options for a database of the given name, and creates the same driver over it, for the [copies of the database](testing.md#copies-of-the-database).
It sets the name in the startup parameters too, which postgres.js prefers to its `database` option.
`createOrchidDb` attaches the Orchid instance to the database and the client that supplies the connection metadata, with the definition of the codecs; the database must use the driver of `createOrchidPostgresJsDriver` over that client.
It rejects the `db` option of Orchid, which Orchid prefers to the adapter and which would run the queries on the pool of another instance.

`createOrchidPostgresJsDriver` of `postgres-js.ts` creates the postgres.js driver of kern-db with the `getNativeParameters` option, which reads the JavaScript values of an `OrchidStatement` from the execution under its module-private `orchidExecution` symbol, so that postgres.js serializes them as when Orchid runs the statement ([decision](../decisions/drivers/native-parameters.md), [values](../decisions/drivers/orchid-values.md)).
The option also sets the parsers of its client in that execution, which tells the runner of `postgresJsCodecs` which client runs the statement, since a copy of the database has a client of its own and `DriverResult` does not name it.
The execution is an object of its own, so that a copy of the statement, such as with a comment, still reaches it.
The text statements of Kern run on it as on the driver without the option.
The driver also supplies these values to the [events of statements](drivers.md#events-of-statements), so `onStatement` in the `database` options receives them without code of the adapter.
`Database.execute` passes the statement object to the driver unchanged, as [drivers](drivers.md) require.

## Orchid bridge

`adapter.ts` implements Orchid's `Adapter` with `Database.execute` and `transaction`.
It never borrows a native connection, issues transaction-control SQL, or calls Orchid's native transaction manager.
Its `query` and `arrays` reject direct transaction and savepoint commands, such as `COMMIT` of `$query`, with `TypeError` before it runs, by `isTransactionControl` of `kern-db/builder`, so that it cannot end a transaction of Kern ([decision](../decisions/transactions/transaction-control-in-sql-text.md)).
Statements that change settings of a transaction or a session, such as `SET TRANSACTION`, run as any other statement; changing an isolation level passed to a transaction from SQL text breaks the check of the isolation of a nested transaction, which compares the level that was passed.
The callback transaction API maps supported isolation levels, `readOnly`, and `deferrable` to Kern, also of a nested transaction, and rejects unsupported options before the callback.
It reads the `then` of a query that the callback returns without awaiting it while the `schema` and `log` options of the transaction are in the scope of Orchid, by resolving the result of the callback inside that scope.
Kern decides the ownership, lifetime, and nesting of every transaction and savepoint ([decision](../decisions/transactions/orchid-adapter.md)).

`orchid.ts` installs behavior only on the created instance and its query bases; it does not change global Orchid prototypes.
Clones and relation queries inherit their base's bridge.
The instance's async storage retains Orchid logging and schema scopes but projects transaction presence from `isInTransaction` of Kern, so that Orchid starts its automatic transactions in a test transaction as in production.
State that Orchid stores drops the projected transaction, which must not outlive the Kern transaction that it describes.
`ensureTransaction` delegates directly to Kern rather than interpreting the presence of an Orchid options scope as a transaction.
The query `then` accessor captures execution context before thenable assimilation to retain it when Bun invokes the function outside its originating async context.
Its setter keeps the `then` that pqb gives a query of `.none()` as pqb assigns it, since pqb compares that function by identity.
Queries constructed in one context and first executed in another use the latter; this is not transaction stamping at query construction.

Inside a transaction, the storage gives Orchid the after-commit scope of `commit-hooks.ts`.
The list of the scope passes every hook that Orchid pushes, of `$afterCommit`, a table, or a query, to [`afterCommit`](transactions.md#callbacks-after-the-commit) of the database ([decision](../decisions/transactions/orchid-adapter.md)).
Kern therefore drops the hooks of a level that rolled back, and awaits the rest before the outermost transaction resolves.
The hooks of one query are one callback, also those of the tables of its nested writes, which Orchid pushes right after its own with the same array of records; to join them, the list keeps the hooks of the last query until the next microtask.
The callback runs the hooks at once, and passes their errors in an `AfterCommitError` to the handlers of `catchAfterCommitError` of the query, or to `onAfterCommitError` of the database when the query has no handler.
It waits for all handlers, and passes their errors to `onAfterCommitError` in an `AggregateError`.
Where Orchid sees no transaction, also in a test transaction alone, it runs the hooks itself, without the adapter.

A query marked for recovery by `catch`, `catchUniqueError`, or `recoverable` runs as a clone without the mark, in a nested Kern transaction inside a transaction block and directly outside one, so Orchid does not reach its own savepoint protocol.
A recoverable write of `.none()`, such as `.none().orCreate(data).recoverable()`, bypasses the accessor and recovers through `savepoint` of the adapter, which runs its callback in a nested Kern transaction.
The callback is the call of `query` or `arrays` of the adapter, including the decoding of the result by the executor; pqb applies `transform` after the savepoint is released, so a failure of `transform` keeps the row, as in Orchid.
Such a write that selects relations reaches `hackySavepoint`, which a later statement releases, and rejects.
The accessor cannot handle such a query: pqb recognizes it by the identity of its `then`, also while it builds a recoverable query, such as an `orCreate` after `recoverable()`.
The test helper of pqb records pending levels under a private `trxForTest` symbol before calling `transaction`; the bridge detects that record and rejects before its callback installs a fallback or holds a transaction open.
The storage fallback setter also rejects independent fallback state.
Kern's test helpers operate on the shared database and isolate both query layers.

Errors that PostgreSQL returns for the statements of Orchid tables are translated from Kern `QueryError` and its native cause into Orchid error fields; Orchid does not translate those of its queries of SQL text, such as `$query`, which reject with Kern `QueryError`.
Connection and transaction-lifetime errors remain Kern errors.
Local parsing, transform, or hook errors roll back only when they escape the owning callback, including automatic Orchid hook transactions and the nested transaction of a recoverable query.
A value that postgres.js fails to serialize rejects with `ConnectionError`, which prevents commit even if caught, also in a recoverable query.

## Execution and codecs

The required `codecs` option of `createOrchidInterop` chooses how the queries of all its instances convert values, apart from the client of the pool ([decision](../decisions/drivers/choice-of-orchid-codecs.md)); the statements of Kern on the same database do not depend on it.
Without it, the promise of `createOrchidInterop` rejects with a `TypeError` that names the choices, before the pool opens.

`OrchidCodecs` is opaque: its `CodecsDefinition` is under a symbol that no entry point exports, and only `createCodecs` and `readCodecs` of `codecs.ts` reach it.
The definition has the driver adapter of Orchid whose metadata, such as `jsonEncodedByDriver`, tells Orchid how to build queries, and `createRunner`, which returns the `StatementRunner` of a database: it takes the JavaScript values of a statement and returns its text result with the parsers of the columns.
`createExecutor` of `executor.ts` builds the results of Orchid from any runner.
The native errors of the pool come from postgres.js whatever the codecs, so `assignError` reads them by the `errorFields` of the postgres.js adapter of Orchid.
On a driver of another client, such as one that an application passes to `wrapTestWithCommits`, an error keeps its code and constraint, and may lose other fields, such as the table.

Parsers are selected once per result column; SQL null bypasses parsing.
Object rows retain the last repeated name and define `__proto__` as an own data property; arrays retain every position.
Command counts preserve the nullable count of both postgres.js and node-postgres for DDL and empty SQL.
`createOrchidPostgresJsDriver` rejects a client that transforms result values, whatever the codecs, and `postgresJsDriver` rejects one that transforms columns or rows.

### Codecs of postgres.js

`createPostgresJsRunner` creates the runner of `postgresJsCodecs`, which passes the values of a compiled Orchid statement to the database in an `OrchidStatement`, and gives the executor `options.parsers` of the Orchid-configured client that ran it ([decision](../decisions/drivers/orchid-codecs.md)): the OIDs of the types that a database defines differ between the database and its copies.
A statement that ran on no driver of `createOrchidPostgresJsDriver`, such as in an external transaction, is decoded with the parsers of the client of `createOrchidInterop`.
postgres.js applies the serializers of the client that runs a statement by the parameter types that PostgreSQL resolves on the execution connection, as for Orchid itself.
An [external transaction](transactions.md#external-transactions) of the database runs statements on its `ExternalConnection`, and that of `postgresJsConnection` sends only the text `parameters`, which an `OrchidStatement` leaves empty, so PostgreSQL rejects such a statement with values there for its missing parameters.
postgres.js loads the metadata of database-defined domains and arrays, for both parsers and serializers, once for each client, when a statement first meets an unknown type, unless `fetch_types` of the connection is `false`, and has no refresh operation.
It reads the catalog on another connection, so it misses a type that the current transaction created.

### Codecs of node-postgres

The runner of `nodePostgresCodecs` serializes parameters to text and gives the executor the parsers of results, both by `pg` rather than the client of the pool.
It sends a statement of text `parameters` alone, so the statement also runs in an external transaction, and `onStatement` receives the text.

- `prepareValue` of `pg` serializes the parameters.
  A `Buffer`, which `pg` sends in the binary format, becomes the text of a `bytea`.
  A value that `pg` fails to serialize rejects before the statement is sent, so it does not end the transaction.
- The parsers come from the `types` option, `pg.types` by default, and are read for each result, so that `setTypeParser` applies also after the codecs were created.
- `textTypes` lists the types that Orchid keeps as text whatever parsers `pg` has, a copy of `defaultTypeParsers` of `pqb/node-postgres`, which does not export it; the tests compare the results with that adapter.

## External transactions of a native instance

`runInOrchidTransaction` of `orchid-transaction.ts` serves a native Orchid instance of `createDb` or `orchidORM` of `orchid-orm/postgres-js`, which keeps its pool and owns its transactions, unlike the instances of `createOrchidInterop`, where Kern owns them and Orchid's `testTransaction` is rejected.
It runs a callback in an [external transaction](transactions.md#external-transactions) of a Kern database over the innermost running scope of Orchid's current transaction, test transactions included, and never runs Orchid's statements, which keep running through Orchid.
Called without a database, it runs the callback by `runInExternalTransaction` of kern-db, which passes it a database without a pool, so that an application without a Kern database needs no driver; the number of arguments tells the form, since a callable object could fit either type of the second.

- It reads the postgres.js client of that scope from private state that Orchid does not expose: `client` of the `TransactionAdapterClass` that `$getAdapter()` returns in a transaction, which a test transaction wraps in a `TestTransactionAdapter` under `adapter`, once for each instance whose test transaction shares the connection.
  It recognizes the wrapper by `trx` without `client`, and the client by `savepoint`, which only the client of a transaction or a savepoint of postgres.js has, and throws an `Error` that names the tested versions for any other shape, such as of the bridge of `createOrchidInterop`, which has no `client`, or of node-postgres.
  Outside a transaction, where `isInTransaction` of the adapter is `false`, it throws `TypeError`; `$isInTransaction` of the instance is `false` in a test transaction, so it is not used.
  Each instance keeps its transaction in an async storage of its own, also over a shared adapter, so the instance must be the one that started the transaction or the test transaction.
- Orchid replaces `client` while one of its savepoints runs and restores it after, and postgres.js remembers a failed statement on the client that sent it, also the client of an enclosing scope while a savepoint runs, so it reads the client for every statement, and creates the connection of `postgresJsConnection` again only when the client changes, so that a failure in a savepoint of Orchid fails only that savepoint.
- postgres.js rolls back and rejects a scope of `sql.begin` or `sql.savepoint` whose callback resolves after a statement failed on its client, as [drivers](drivers/postgres-js.md) describe, and `$transaction` of Orchid rejects with it.
  So that the code after the call does not continue in a scope that can only roll back, `runInOrchidTransaction` records the first error of a statement that ran on the client of the scope that was current when it was called, and rejects with an `Error` whose `cause` is that error.
  Before it checks for a recorded error, it waits for the statements already sent on the connection, since the level stops accepting statements when its callback settles but does not wait for those.
  When the callback or `externalTransaction` rejects, it rejects with that error instead.
  A failure on the client of a savepoint of Orchid that started in the callback is not recorded: postgres.js rejects that savepoint, and Orchid rejects its nested `$transaction` by itself.
  When the callback of that `$transaction` resolves before such a statement fails, postgres.js has already ended the scope of the savepoint without a failure on its client, and the statement fails the enclosing scope with no record; recording it would also fail a savepoint that rolled back a failure it awaited, so the callback of a nested `$transaction` of Orchid must await the statements of Kern that it starts.
- `afterCommit` of the connection adds a hook for each callback to the after-commit scope of Orchid that runs the code, read from the private `asyncStorage.afterCommitScope` of the instance, since Orchid drops hooks by the nested `$transaction` that added them.
  Orchid starts all hooks of a transaction at once, so each hook runs its callback after that of the previous one, also of another call in the same transaction, which it finds by the list of hooks that the scopes of one transaction share.
  Without a scope, as in a test transaction alone, the connection has no `afterCommit`, since nothing commits there; `$isInTransaction` of Orchid does not tell it, since in a test transaction it also returns `true` for a transaction that runs beside the code.
  A nested level of Kern holds its callbacks until its `RELEASE` and does not learn that a `$transaction` of Orchid inside it rolled back, so a callback added there runs when the level succeeds.
- A statement of an instance of `createOrchidInterop` with values does not run on the connection with `postgresJsCodecs`, since the connection sends only the text parameters of Kern, as [their description](#codecs-of-postgresjs) tells; Orchid's public `adapter.query()` is not used as the connection ([decision](../decisions/transactions/external-transactions.md#the-query-executor-of-the-owner-as-the-connection)).

## Tests

The tests of the runners of both codecs beside their modules compare them with the native execution of Orchid on each driver; the tests of `getNativeParameters` belong to kern-db.
Acceptance tests in `tests/` use real Orchid tables and Kern queries through the entry point for CRUD, relation reads, nested writes, automatic hook transactions, both transaction entry points, nested rollback, recoverable queries, after-commit hooks, concurrency, schema scopes of concurrent and nested transactions, the options of a transaction for a query that its callback returns directly, isolation, test levels, queries in `prepare` and in tests of `wrapTestWithCommits`, late work, several instances over one database, transaction control in SQL text, and unsupported features.
The tests of `runInOrchidTransaction` beside its module check its errors with fake adapters, what a real commit of native Orchid keeps, read from another connection, and the callbacks of `afterCommit`, also in Orchid's `testTransaction`.
`tests/external-transaction.test.ts` applies a history of `kern-migrations`, a development dependency, in Orchid's `testTransaction`, with the database of the call and with a database of the test, with a nested test level, a failing migration, and the rollback of the outer level.
`tests/node-postgres-codecs.test.ts` runs the same queries on a native instance of `orchid-orm/node-postgres` and through `nodePostgresCodecs`, and compares the results and the stored JSON; it also covers nested, test, committing, and external transactions.
The package test installs the packed adapter without `pg`, type-checks a consumer, and runs shared transactions and a transaction started by a native instance of Orchid on Node.js; another consumer installs `pg` and uses `nodePostgresCodecs`.
