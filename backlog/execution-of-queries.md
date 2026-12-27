# Execution of queries

Ways to run a query that kern-orm lacks.

## Prepared statements

A statement prepared once under a name and run with other parameters, as `prepare` of Drizzle ORM ([docs](https://orm.drizzle.team/docs/perf-queries)) and `$prepare` of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/orm-methods.md#prepare)) do.
The drivers of kern-orm send unnamed statements ([docs](../docs/orm/testing.md#plans-of-queries)).

An application of Orchid ORM needs them for queries that check access through many joins, which PostgreSQL plans longer than it runs them.

- Measure such a query with named and unnamed statements, also after PostgreSQL switches to a generic plan, which may be worse for some parameters.
- A statement prepared for one PostgreSQL schema must not run for another one, such as of another tenant whose tables `search_path` finds.
- Keep named statements an explicit choice for a query, so that other queries work through [transaction pooling](../docs/database/drivers.md#connection-poolers) of any pooler.
- Bun SQL returns some values of a named statement in binary, so `bunSqlDriver` requires `prepare: false` ([decision](../contributing/decisions/drivers/bun-sql-results.md)).

## Streaming of results

The rows of a large result read as they arrive, such as through a cursor, as `stream` of Kysely does with `pg-cursor` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/dialect/postgres/postgres-dialect-config.ts)).

## Cancelling queries

A running query cancelled on the server by an `AbortSignal`, as `signal` of `execute` of Kysely does with `inflightQueryAbortStrategy` of `'cancel query'`, which tries `pg_cancel_backend`, or of `'kill session'`, which tries `pg_terminate_backend`; its default, `'ignore query'`, only stops waiting for the result ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/util/abort.ts)).
The methods of a connection for the first two are optional, and on a connection without the method, a query with a `signal` and such a strategy rejects before it runs.

- Decide how a cancelled query in a transaction ends it, since PostgreSQL aborts the transaction.

## Cached results

The results of a query reused from a cache until a mutation of its tables, as the cache of Drizzle ORM 0.45.4 does ([source](https://github.com/drizzle-team/drizzle-orm/blob/0.45.4/drizzle-orm/src/cache/core/cache.ts)).

- A statement of SQL text, or of another process, changes the tables without the cache knowing.
