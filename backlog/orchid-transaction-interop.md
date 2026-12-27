# Orchid transaction interoperability

`@kern-orm/orchid-interop` supports shared queries and callback transactions through either ORM, nested savepoints, recoverable queries, transaction detection, and Kern's test helpers.
Its [architecture](../contributing/architecture/orchid-interop.md) defines the supported versions and boundaries.
Migrations and table-definition generation are separate work.

## Application acceptance

Connect the adapter to one existing application and convert a small service function to a Kern singleton.
Exercise that function inside both Orchid-owned API calls and Kern transaction calls.
Inventory the application's use of the explicitly unsupported features before expanding its supported scope.

Extend the acceptance cases for the actual application's relation graphs, nested writes, dynamic tenant schemas, and schema/log scopes.
Check timed-out tests and late callbacks against the migrated application harness; keep Kern as its transaction owner.

Cover these cases, each of which an application of Orchid ORM has:

- Two sets of tables with the same keys over one pool, such as a registry of tenants and the tables of a tenant: creating a tenant writes the registry, migrates the schema of the tenant, and inserts its first records on one connection, and an error rolls back everything; a write of a tenant that fails to charge in the registry rolls back too.
- SQL that another library runs in the current transaction, such as a queue of jobs or an outbox of events, also in a transaction that rolls back.
- Tests without the test helpers of either library, so that a replaced transaction does not hide an error.

Experiments with reduced models found no blocker in the first two cases, with these adjustments:

- `migrate` of rake-db with `transactionSearchPath` rejects, since it uses `setConfig`: run it in `database.transaction` with `searchPath`, and give `migrationsTable` its schema.
- A library that sends several statements in one query without values through the adapter of Orchid, as the migrator of Graphile Worker does, rejects with `42601`.
  Give such a library a way to run its scripts by `database.script`; do not run a query again as a script after `42601`, since any SQL text would then skip the check of transaction control.

## Several Orchid instances

`createOrchidInterop` opens a pool for one set of tables, so an application with several Orchid instances over one pool cannot move them one by one.
Add a factory that opens the pool and initializes the codecs once and returns the `database` and a function that creates an instance for a set of tables, since an instance over a `Database` that the application created would need a client with the codecs of Orchid.

- In a prototype, instances with the same table keys shared transactions of either ORM, nested rollbacks, concurrent tenants by `searchPath`, and test transactions.
- Decide what `$close` of such an instance does: in the prototype it does nothing, and only the database closes the pool, while `$close` of the instance of `createOrchidInterop` closes it.
- Name the factory, and decide whether `createOrchidInterop` stays beside it.

## Orchid with Knex

An application may run Orchid ORM and Objection.js in common transactions while it moves to kern-orm.
The [test of the three libraries](../packages/knex-interop/tests/shared-transaction.test.ts) covers a transaction started by each of them and a nested rollback.
Add the cases that passed in a prototype on Bun and Node.js:

- queries built before the transaction or run after an `await`, without an explicit transaction;
- an automatic transaction of an Orchid hook with queries of the others;
- a schema change by Knex that rolls back;
- a deferred constraint that fails at `COMMIT`, a caught error of a statement, and a connection lost at `COMMIT`, none of which runs the callbacks of `afterCommit`;
- queries of each library that start after the transaction ended;
- concurrent transactions.

Cover also a migration in a test transaction, which the prototype ran only with instances of Orchid.

Check what another connection sees before the commit, so that a query outside the transaction fails the test.

## After-commit hooks

Run the hooks that Orchid registers inside a Kern transaction, `$afterCommit` and those of tables and queries, through [`afterCommit` of the database](../contributing/architecture/transactions.md#callbacks-after-the-commit), which runs them after the outermost commit and drops them with their savepoint.
The adapter rejects them until then ([#4](https://github.com/IlyaSemenov/kern-orm/issues/4)).

- Outside a transaction, `afterCommit` throws, while Orchid runs `$afterCommit` on the next microtask, and the hooks of a query after its statement.
- Decide whether `catchAfterCommitError` is supported: it gets the result of the transaction and the results of all hooks, while `afterCommit` runs each callback on its own.

## Callbacks in transactions of Orchid

`runInOrchidTransaction` gives its connection no `afterCommit`, so `afterCommit` of the database throws in it.
`$afterCommit` of the Orchid instance would register the callbacks in its current transaction or savepoint, but Orchid also runs its hooks after [a transaction that did not commit](../contributing/comparison/transactions.md#callbacks-after-the-commit), so do not pass the callbacks to it while it does.

## Nested transactions in transactions of Orchid

A nested transaction of the database in `runInOrchidTransaction` that rolls a failed statement back still fails the scope of Orchid, a transaction or a savepoint, whose client ran the statement, since its connection has no `openSavepoint`, unlike that of [`postgresJsConnection`](../contributing/architecture/drivers/postgres-js.md).

- Open the savepoint on the client of the current scope of Orchid, and record only the failures of statements on the client of the scope that runs the call.
- Decide how queries of Orchid inside such a nested transaction run: Orchid sends them on the client of its own scope, so a failed one would still fail that scope.

## Local failures

Decide how caught local result-decoding failures should mark the owning transaction for rollback.
They currently roll back when propagated out of the callback, as application hook errors do.
Serialization failures conservatively prevent commit, also in a recoverable query; decide whether its nested transaction could recover from them without weakening that guarantee.

## Options and codec metadata

Add the transaction options an application needs, including `readOnly`, `deferrable`, and scoped `role` / `setConfig`, with restoration after nested transactions.
Unsupported options must continue to reject before running the callback or executing a query.

Add a way to refresh database-defined codecs on the Kern execution path for types created after startup, including inside a transaction.
The factory initializes one client's registries against the same pool, but does not refresh them.
Until then, a value of an enum created after startup reads as usual, while an array of it comes as text, such as `{ready}`.

Only postgres.js is in scope.

## Large results

If large reads limit an application using the adapter, benchmark letting postgres.js decode its Orchid queries directly while Kern continues to return text for ordinary queries.
The [benchmark](../benchmarks/suites/orchid-interop.md) measures the headroom and compares fusing text conversion with letting postgres.js build Orchid rows directly.
Specify how the path preserves pooled and reserved routing, error classification, codec metadata, and the adapter's object and array result semantics before expanding the driver contract.

## Legacy test harness

The adapter requires Kern's test helpers and rejects Orchid's `testTransaction` before its callback installs an independent fallback.
Decide from application migration experience whether delegating the old helper to Kern would justify another version-specific bridge.
An independent fallback must never let late work enter another test or escape to the pool.
