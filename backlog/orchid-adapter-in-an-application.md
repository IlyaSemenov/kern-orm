# Orchid adapter in an application

Connect `@kern-orm/orchid-interop` to one existing application, and convert a small service function to kern-orm with the `db` of the application.
Call that function in transactions of both `orchid.$transaction` and `db.$transaction`.
Inventory the application's use of the explicitly unsupported features before expanding its supported scope.

Extend the acceptance cases for the actual application's relation graphs, nested writes, dynamic tenant schemas, and schema/log scopes.
Check timed-out tests and late callbacks against the migrated application harness; keep Kern as its transaction owner.

Cover these cases:

- Two sets of tables with the same keys over one pool, such as a registry of tenants and the tables of a tenant: creating a tenant writes the registry, migrates the schema of the tenant, and inserts its first records on one connection, and an error rolls back everything; a write of a tenant that fails to charge in the registry rolls back too.
- SQL that another library runs in the current transaction, such as a queue of jobs or an outbox of events, also in a transaction that rolls back.
- Tests without the test helpers of either library, so that a replaced transaction does not hide an error.

Experiments with reduced models found no blocker in the first two cases, with these adjustments:

- `migrate` of rake-db with `transactionSearchPath` rejects, since it uses `setConfig`: run it in `database.transaction` with `searchPath`, and give `migrationsTable` its schema.
- A library that sends several statements in one query without values through the adapter of Orchid, as the migrator of Graphile Worker does, rejects with `42601`.
  Give such a library a way to run its scripts by `database.script`; do not run a query again as a script after `42601`, since any SQL text would then skip the check of transaction control.
