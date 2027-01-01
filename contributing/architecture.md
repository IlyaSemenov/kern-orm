# Architecture

kern-orm is a fully typed relational query builder for PostgreSQL rather than a traditional ORM.
It has no managed entities, identity map, dirty tracking, or unit of work.

Its core promises:

- Queries infer results, parameters, nullability, and nested selections.
- Nested relations load in a constant number of round trips through subqueries that aggregate their rows as JSON.
- Queries join the ambient transaction of the current async context without passing a transaction around.

What a version may change follows [package compatibility](architecture/compatibility.md).

[Decisions](decisions.md) record the trade-offs between designs, with their alternatives and costs, and the contracts here link them.

## Motivation

kern-orm exists to solve problems of production projects on Orchid ORM:

- Test isolation ([orchid-orm#798](https://github.com/romeerez/orchid-orm/issues/798)): code that outlives a timed-out test or hook keeps querying, and its queries must not run in the transaction of another test or on the pool.
  A test transaction level belongs to the callback of one test run, and a failure to start one rejects instead of hanging.
- Transaction routing ([orchid-orm#803](https://github.com/romeerez/orchid-orm/issues/803), [#808](https://github.com/romeerez/orchid-orm/issues/808)): every statement of a transaction, including its own settings, runs on its connection, whatever options wrap the call.
- After-commit hooks ([orchid-orm#817](https://github.com/romeerez/orchid-orm/issues/817), [#825](https://github.com/romeerez/orchid-orm/issues/825)): hooks run for the work that was committed, never for work rolled back to a savepoint, whichever instance of the database registered them.
- Reusable column types ([orchid-orm#405](https://github.com/romeerez/orchid-orm/issues/405)): a type is a standalone value that unrelated projects share, extend, and compose without a base table or a validation library.
- Column naming conventions ([orchid-orm#197](https://github.com/romeerez/orchid-orm/issues/197)): the conversion of column keys to physical names is a function that an application chooses, rather than a fixed option that gives `user_i_d` for `userID`.
- Shared tables across schemas ([orchid-orm#696](https://github.com/romeerez/orchid-orm/issues/696)): tenant and SaaS schemas share table declarations with their own relations, and typed business logic shared between them uses only what both have.
- Dynamic PostgreSQL schemas ([orchid-orm#762](https://github.com/romeerez/orchid-orm/issues/762)): a PostgreSQL schema resolved at runtime, such as the schema of the current tenant from the async context, is read only when a query is compiled or `$schemaName` of its `Db` is read, never when a database is created or a schema is bound.
- Singleton tables ([orchid-orm#752](https://github.com/romeerez/orchid-orm/issues/752)): a table that holds at most one row, such as application settings, is read and upserted without a sentinel key passed to every query or an `all()` that needs a comment at every use.
- Migration verification ([rake-db-testing](https://github.com/IlyaSemenov/rake-db-testing)): migrations apply, roll back to the structure before them, and apply again, and migration tests check how each migration transforms existing rows; [`kern-migrations/testing`](architecture/migrations/verification.md) includes it.

## Layers

Module paths are relative to the `src/` directory of their package: `packages/db/src/` for `kern-db`, and `packages/orm/src/` for `kern-orm`.

- The database layer, the package `kern-db` (`packages/db/`), runs statements on the connections of a driver.
  It holds the `Database` of transactions, sessions, and advisory locks, the driver contract, its errors, and the drivers, the test helpers, the contract of types, the built-in types, its SQL fragments with their renderer, its queries of SQL text, the rows modes of results with the errors of a result that breaks its contract and the decoding of flat results, and the text representations of the values that it reads and writes itself, such as of arrays and Booleans.
  It imports no other package of the repository, also for types; only its tests and the test helpers of its modules import the [test harness](architecture/testing.md).
  The other workspaces import it only through its entry points; `packages/db/tests/boundaries.test.ts` checks both ([decision](decisions/packages/database-package.md)).
  - `kern-db`: the `Database` and `runInExternalTransaction` ([transactions](architecture/transactions.md)), the driver contract and its errors ([drivers](architecture/drivers.md)), the contract of types and the SQL fragments ([types and expressions](architecture/types.md)), and `queryOn` and the types and errors of queries of SQL text ([queries of SQL text](architecture/sql-queries.md)).
  - `kern-db/types`: the built-in types ([types and expressions](architecture/types.md)).
  - `kern-db/postgres-js`, `kern-db/node-postgres`, and `kern-db/bun-sql`: the drivers, and `postgresJsConnection` of `kern-db/postgres-js` ([drivers](architecture/drivers.md)).
  - `kern-db/testing`: the test helpers and the driver contract ([testing](architecture/testing.md)).
  - `kern-db/builder`: what a query builder on top of it compiles and decodes with ([SQL generation](architecture/sql.md)).
  - `kern-db/internal`: the types that declarations of consumers name and the root does not export, which are not a public contract ([package compatibility](architecture/compatibility.md#public-and-internal-types)); `kern-orm/internal` has those of the ORM, beside the types of its root.
- The ORM, the package `kern-orm` (`packages/orm/`), builds on it through its entry points, as any query builder can.
  - It has no `Database` of its own: its root re-exports `createDatabase` of the layer, a `Db` binds a schema to a `Database` of the layer ([tables, schemas, and Db](architecture/schemas.md)), and `$query` and `$queryOn` of a `Db` start queries of SQL text of the layer ([queries of SQL text](architecture/sql-queries.md)).
  - `kern-orm/db`, `kern-orm/db/types`, `kern-orm/db/builder`, `kern-orm/db/postgres-js`, `kern-orm/db/node-postgres`, `kern-orm/db/bun-sql`, and `kern-orm/testing` re-export the entry points of `kern-db`, so that an application of the ORM, or a package built on it, does not require `kern-db` itself.
  - Its build imports `kern-db` rather than bundling it, so that the values of the layer, such as types, are those of the one `kern-db` of the application.
- The migrator, the package `kern-migrations` (`packages/migrations/`), uses `kern-db` and nothing of `kern-orm`, and takes a `Db` by its members, as [migrations](architecture/migrations.md) describe.
- Extensions of the ORM, such as [`@kern-orm/pagination`](architecture/pagination.md) and `@kern-orm/reorder` (`packages/reorder/`), are packages of the scope `@kern-orm` that use `kern-orm` only through its public API and require it as a peer dependency, as [reorder](architecture/reorder.md) describes ([decision](decisions/packages/extension-packages.md)).

A workspace imports another one only by its name, never a module of it by a relative path, which the build of a package would bundle; `packages/db/tests/boundaries.test.ts` checks this too.

## Map

- [Types and expressions](architecture/types.md)
  - `kern-orm`: `type/type.ts`.
  - `kern-db`: `transformWithNull` and `decodeNull` of `type/type.ts`.
  - [Types of the database layer](architecture/types/database-layer.md)
    - `kern-db`: `type/`, `types.ts`, and the types and `jsonNull` of `index.ts`.
    - `kern-orm`: `type/builtins/` and `types.ts`.
  - [Expressions](architecture/types/expressions.md)
    - `kern-orm`: `expression/` apart from `expression/sql.ts`, and `type/boolean.ts`, `type/text.ts`, `type/number.ts`, `type/computed-value.ts`, and `type/type-name.ts`.
  - [Parameters and SQL fragments](architecture/types/sql-fragments.md)
    - `kern-orm`: `expression/sql.ts`, `query/alias-of.ts`, `query/rows-of.ts`, `query/column-name-of.ts`, and `query/aliased-source.ts`.
    - `kern-db`: `sql/fragment.ts`, `sql/parameter.ts`, and the fragments of `index.ts`.
- [Tables, schemas, and Db](architecture/schemas.md)
  - `kern-orm`: `table/`, `schema/`, `execution/db.ts`, and `inspection/`.
- [Queries](architecture/queries.md)
  - `kern-orm`: `query/binding.ts`, `query/node.ts`, `query/state.ts`, `query/select.ts`, and `query/select-method-state.ts`.
  - [Selection](architecture/queries/selection.md)
    - `kern-orm`: `query/selection.ts`, `query/projections.ts`, `query/fixed.ts`, `query/column-refs.ts`, `query/computed.ts`, `query/relations.ts`, `query/relation-names-of.ts`, and `query/record.ts`.
    - `kern-db`: `selected-columns.ts`.
  - [Queries as sources](architecture/queries/sources.md)
    - `kern-orm`: `query/query-source.ts`, `query/cte.ts`, `query/union.ts`, `lowering/source.ts`, `lowering/union.ts`, and `lowering/varying.ts`.
  - [Joins](architecture/queries/joins.md)
    - `kern-orm`: `query/join.ts` and `lowering/join.ts`.
  - [Results](architecture/queries/results.md)
    - `kern-orm`: `query/rows.ts` and `query/conversion.ts`.
  - [Filters](architecture/queries/filters.md)
    - `kern-orm`: `query/filters.ts`, `query/matches.ts`, `query/resolve-values.ts`, `query/operand.ts`, `query/find.ts`, `query/table-scope.ts`, `query/scoped-key.ts`, and `query/derived/deleted-records.ts`.
  - [Sorting and pagination](architecture/queries/sorting.md)
    - `kern-orm`: `query/order.ts`, `query/pagination.ts`, `query/keyset.ts`, and `query/derived/` apart from `query/derived/deleted-records.ts`.
  - [Distinct rows](architecture/queries/distinct.md)
    - `kern-orm`: `distinct` and `distinctOn` of `query/select.ts` and the keys of `distinctOn` in `query/group.ts`.
  - [Aggregates](architecture/queries/aggregates.md)
    - `kern-orm`: `query/aggregate.ts`, `query/exists.ts`, `query/group.ts`, and `execution/error-hint.ts`.
  - [Row locks](architecture/queries/locks.md)
    - `kern-orm`: `query/lock.ts`.
  - [Helpers](architecture/queries/helpers.md)
    - `kern-orm`: `query/helper.ts` and `query/reusable-expression.ts`.
  - [Execution](architecture/queries/execution.md)
    - `kern-orm`: `execution/db.ts`, `query/can-skip-statement.ts`, `query/may-aggregate.ts`, and `recover` and `compileToSQL` of `query/binding.ts`.
    - `kern-db`: `sql/comment.ts`.
- [Mutations](architecture/mutations.md)
  - `kern-orm`: `query/mutation.ts`, `query/values.ts`, `checkConflictScope` of `query/scoped-key.ts`, and `execution/keep.ts`.
- [Queries of SQL text](architecture/sql-queries.md)
  - `kern-db`: `sql/query.ts`, `sql/columns.ts`, `selected-columns.ts`, and `query` and `script` of `database.ts`.
  - `kern-orm`: `$query`, `$queryOn`, and the scripts of `execution/db.ts`, and `query/columns-of.ts`.
- [SQL generation](architecture/sql.md)
  - `kern-orm`: `ast/`, `lowering/`, `compiler/`, and `result/`.
  - `kern-db`: `result.ts`, `identifier.ts`, `sql/transaction-control.ts`, and `builder.ts`.
  - [Nested rows](architecture/sql/nested-rows.md)
    - `kern-orm`: `lowering/nested.ts`, `lowering/page.ts`, the derived sources of `lowering/order.ts`, and `mayAggregateSources` of `ast/references.ts`.
- [Transactions](architecture/transactions.md)
  - `kern-db`: `database.ts` and `transaction/`.
- [Testing](architecture/testing.md)
  - `kern-db`: `testing/`, except `testing/driver-contract.ts`, and `transaction/test-levels/`.
  - The repository: the test harness in `testing/`, and the package tests in `packages/*/tests/package/`.
- [Drivers](architecture/drivers.md)
  - `kern-db`: `driver.ts`, `driver-error.ts`, `error-condition.ts`, `error-condition-codes.ts`, `testing/driver-contract.ts`, `statement/`, `listener/`, and `drivers/`.
  - [postgres.js](architecture/drivers/postgres-js.md): `drivers/postgres-js.ts` of `kern-db`.
  - [node-postgres](architecture/drivers/node-postgres.md): `drivers/node-postgres.ts` of `kern-db`.
  - [Bun SQL](architecture/drivers/bun-sql.md): `drivers/bun-sql.ts` of `kern-db`.
- [Migrations](architecture/migrations.md): `packages/migrations/`; in its `src/`, `index.ts`, `migration.ts`, `history.ts`, `options.ts`, `files.ts`, and the targets of `target.ts`.
  - [Applying and rolling back](architecture/migrations/applying.md): `migrate.ts`, `error.ts`, and the table of versions and the search path of `target.ts`.
  - [Adopting a schema of another migrator](architecture/migrations/adopting.md): `adoption.ts` and `helpers/adopt-or-create.ts`.
  - [Helpers](architecture/migrations/helpers.md): `sql.ts`, `helpers/step.ts`, and `helpers/enums.ts`.
    - [Tables, columns, and constraints](architecture/migrations/helpers/tables.md): `helpers/tables.ts`, `helpers/columns.ts`, `helpers/constraints.ts`, `helpers/column-changes.ts`, and `helpers/prefixed-rename.ts`.
    - [Indexes](architecture/migrations/helpers/indexes.md): `helpers/indexes.ts`.
    - [Sequences](architecture/migrations/helpers/sequences.md): `helpers/sequences.ts`.
    - [Views](architecture/migrations/helpers/views.md): `helpers/views.ts`.
    - [Functions](architecture/migrations/helpers/functions.md): `helpers/functions.ts`.
    - [Triggers](architecture/migrations/helpers/triggers.md): `helpers/triggers.ts`.
    - [Extensions](architecture/migrations/helpers/extensions.md): `helpers/extensions.ts`.
  - [Command line](architecture/migrations/command-line.md): `cli.ts` and `cli/`.
  - [Verification](architecture/migrations/verification.md): `testing.ts` and `verification/`.
- [Orchid interoperability](architecture/orchid-interop.md): the `packages/orchid-interop/` adapter.
- [Knex interoperability](architecture/knex-interop.md): the `packages/knex-interop/` adapter.
- [Pagination](architecture/pagination.md): the `packages/pagination/` extension.
- [Reorder](architecture/reorder.md): the `packages/reorder/` extension.
- [Package compatibility](architecture/compatibility.md): the ranges by which the packages of the repository depend on each other, the types that entry points export, and `internal.ts` and `tsdown.config.ts` of the packages.
