# Queries of SQL text

## Rows of SQL text

A query of SQL text decodes each field from the result column of its key by the type of the field, and rejects a result without the column.

- Drizzle ORM, lacks: it types the rows of `execute` by a type argument that nothing checks ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/async/db.ts#L270-L336)).
- Kysely, lacks: it types the rows of `sql` by a type argument that nothing checks ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L79)).
- Prisma ORM, differs: it types the rows of `$queryRaw` by a type argument that nothing checks ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/using-raw-sql/raw-queries#typing-queryraw-results)), and its preview feature TypedSQL generates the types of the rows of a SQL file from the database ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/using-raw-sql/typedsql)).
- Orchid ORM, lacks: it types the rows of `$query` by a type argument that nothing checks, over the values that its driver parses ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/orm-methods.md#query)).

## Columns of an alias in SQL text

`aliasOf` gives the columns of a table under an alias of SQL text as references typed by the table, qualified by the alias, and names the table with the alias where the text interpolates it.

- Drizzle ORM, differs: `alias` gives the columns of the table qualified by the alias in `sql` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L195-L208)), and the alias interpolated alone is only the alias, `"parent"`, so the text names the table beside it, such as `${user} ${parent}` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L258-L271)).
- Kysely, differs: `eb.ref("r.state")` is typed by the sources of its query, such as of `selectFrom("job as r")`, and `sql` interpolates it ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L422-L482)); outside a query, `expressionBuilder<DB, TB>()` gives one ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L1372-L1385)), whereas `sql.ref` takes any string ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L140-L190)).

## SQL text on a connection of the caller

`queryOn` starts a query of SQL text on any object that executes statements, such as a driver, a reserved connection, or a wrapper that records each statement, with the template and the typed results of `query` of a `Database`.

- Kysely, differs: ``sql`…`.execute(db)`` runs a fragment on any provider of an executor, such as a `Kysely` or its transaction ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/raw-builder.ts#L139-L142)).
- Postgres.js, differs: `sql.reserve()` returns the template of a reserved connection ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L183-L191)), as `sql.begin` passes the template of a transaction to its callback ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L269)).
- Drizzle ORM, differs: `execute` is a method of a database ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/async/db.ts#L270-L336)), which the transaction that `transaction` passes to its callback is too ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/async/session.ts#L126-L129)).

## Prepared statements of SQL text

`prepare` of a query of SQL text marks its statement, which the postgres.js driver runs as a prepared statement of its connection and the other drivers run unprepared, so that a statement that runs often is parsed and planned once on each connection.

- Postgres.js 4.0.0, differs: it prepares a query of a tagged template under `prepare: true` of its client, its default, and a query of `unsafe` only with `prepare: true` of its options ([source](https://github.com/porsager/postgres/blob/v4.0.0/src/index.js#L120-L126), [source](https://github.com/porsager/postgres/blob/v4.0.0/src/pool.js#L87)).
  It keeps at most 1000 prepared statements on a connection and closes the least recently used one ([source](https://github.com/porsager/postgres/blob/v4.0.0/src/connection.js#L204-L220)), and runs a statement again unprepared, on an idle connection outside a transaction, when PostgreSQL no longer has it or rejected it before binding its parameters, such as for a plan whose result types changed ([source](https://github.com/porsager/postgres/blob/v4.0.0/src/connection.js#L851-L896)).
- node-postgres, differs: it prepares a query with `name` once on each client and keeps its name for the life of the client without a bound ([source](https://github.com/brianc/node-postgres/blob/pg@8.23.1/packages/pg/lib/client.js#L500-L512)), and rejects another text under the same name ([source](https://github.com/brianc/node-postgres/blob/pg@8.23.1/packages/pg/lib/query.js#L152-L160)); it neither prepares a statement again nor retries it when PostgreSQL no longer has it or rejects its plan.
- Bun SQL 1.4.5, differs: `prepare` of its client, `true` by default, prepares every statement and keeps the 1024 last used on each connection ([source](https://github.com/oven-sh/bun/blob/bun-v1.4.5/packages/bun-types/sql.d.ts#L687-L693)); a query takes no option of its own.
- Drizzle ORM, lacks: it runs the SQL text of `execute` unprepared ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/session.ts#L164-L172)).
