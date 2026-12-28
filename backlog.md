# Backlog

Work to do, ideas, and questions to research, one file per item, in buckets by importance.
Within Next and Later, items run roughly from the most important; the order is a loose hint, not a plan.
Items of one piece of work that build on each other form a subsection of the bucket of their first item.

## Next

- [Default scopes](backlog/default-scopes.md): a condition that a table declares and applies to its queries by default, such as that a record belongs to the current tenant or is not archived.
- [Partial unique keys](backlog/partial-unique-keys.md): keys that hold among some records, such as those that are not deleted, for `findBy`, relations `one`, and `onConflict`.
- [Relations through several tables](backlog/relations-through-several-tables.md): a relation across more than one table between its sides, also `one`.
- [Selecting records that have nested records](backlog/records-that-have-nested-records.md): leaving out the records whose nested query gives nothing, without repeating its conditions.
- [Older versions of PostgreSQL](backlog/older-versions-of-postgresql.md): SQL for a version that the application states, such as 18.
- [Updating records with values of each](backlog/updating-records-with-values-of-each.md): `UPDATE ... FROM (VALUES ...)` matched by a key.
- [Update from a query](backlog/update-from-a-query.md): `UPDATE ... FROM (SELECT ...)` matched by a key.
- [More JSON operators](backlog/json-operators.md): properties as numbers and dates, changes of a property, and JSON paths.
- [Computed columns](backlog/computed-columns.md): columns defined as expressions, and fields computed at runtime.
- [Writing and checking a baseline](backlog/writing-and-checking-a-baseline.md): a command that creates the baseline of a history, and `verifyMigrations` comparing it with the migrations that it replaces.
- [Features of the comparison matrix](backlog/features-of-the-comparison-matrix.md): rows of the documented features of the Kern libraries and of the features that they lack, reviewed for every project, starting with migrations.

### Adopting a schema of another migrator

- [Adopting a schema of another migrator](backlog/adopting-a-schema-of-another-migrator.md): writing the first migration of `adoptOrCreate` from a dump, and the cases that its check does not cover.
- [Checking a database for drift](backlog/checking-a-database-for-drift.md): a command that reports the objects of a database that its applied migrations did not build or built otherwise, such as an index added by hand.

### Orchid interoperability

- [Several Orchid instances over one pool](backlog/several-orchid-instances-over-one-pool.md): a factory that creates an Orchid instance for each set of tables, such as a registry of tenants and the tables of a tenant.
- [Orchid adapter in an application](backlog/orchid-adapter-in-an-application.md): moving a part of an existing application to kern-orm, and the cases to cover there.
- [Orchid on Bun SQL](backlog/orchid-on-bun-sql.md): the adapter over a pool of Bun SQL, whose transactions Kern owns.

### Speed of queries

- [Native results of drivers](backlog/native-results-of-drivers.md): values that the client decodes instead of text, for queries of kern-orm and of the Orchid adapter.
- [Benchmarks against other libraries](backlog/benchmarks-against-other-libraries.md): a published comparison of speed with other ORMs and query builders.

## Later

- [Other conditions of relations](backlog/other-conditions-of-relations.md): a condition on the source table of a relation, and any condition of the target by a callback.
- [Rows of SQL fragments as sources](backlog/rows-of-sql-fragments-as-sources.md): `from`, `join`, and `cte` of a fragment with declared columns, such as `unnest` or `VALUES`.
- [Options of transactions](backlog/options-of-transactions.md): read-only and deferrable transactions, and the role and settings of a transaction, also in the Orchid adapter.
- [Execution of queries](backlog/execution-of-queries.md): prepared statements, streaming of results, cancelling queries, and cached results.
- [Operators of arrays and of full-text search](backlog/operators-of-arrays-and-text-search.md): `@>`, `<@`, and `&&` of arrays, and `tsvector`, `tsquery`, and `@@`.
- [Arithmetic of dates and intervals](backlog/arithmetic-of-dates-and-intervals.md): `+` and `-` of dates, times, and intervals, whose operands and results differ in type.
- [Upsert](backlog/upsert.md): inserting a record or returning the existing one, telling an inserted row from an updated one, and a condition of the update.
- [Concatenation of text](backlog/concatenation-of-text.md): `||`, and `concat` and `concat_ws`, which skip `NULL`, such as of a full name.
- [Inserting the records of a query](backlog/inserting-the-records-of-a-query.md): `INSERT ... SELECT`.
- [Queries repeated in a statement](backlog/queries-repeated-in-a-statement.md): a key of groups that holds a query, in `HAVING` and `ORDER BY`.
- [Parameters of keys without `param`](backlog/parameters-of-keys-without-param.md): whether the error of a key that needs `param` can tell so.
- [Queries in aggregates of first rows](backlog/queries-in-aggregates-of-first-rows.md): evaluating the argument only over the first rows of `distinctOn`.
- [First rows in another order](backlog/first-rows-in-another-order.md): `distinctOn` in an order that does not start with its keys.
- [First rows after the values of sort keys](backlog/first-rows-after-the-values-of-sort-keys.md): `after` and `before` of a query of `distinctOn`.
- [Other options of aggregate functions](backlog/other-options-of-aggregate-functions.md): `distinct`, `WITHIN GROUP`, and `OVER`.
- [Serializing statement recovery](backlog/serializing-statement-recovery.md): independent helpers can use `recover` in `Promise.all` within one transaction.
- [Columns of a violated unique constraint](backlog/columns-of-a-violated-unique-constraint.md): the keys of its columns on `QueryError`.
- [Integer keys of advisory locks](backlog/integer-keys-of-advisory-locks.md): beside the string keys of `$lock` and `$tryLock`.
- [Lock timeout of one statement](backlog/lock-timeout-of-one-statement.md): limit each lock wait of a parameterized statement from its first table lock, with one round trip on the pool where the driver supports it.
- [Migrating every tenant](backlog/migrating-every-tenant.md): a migration command for every schema of a target.
- [Types in the PostgreSQL schema of a `Db`](backlog/types-in-the-postgresql-schema-of-a-db.md): a cast to a type of `defineType`, such as a composite type in the schema of each tenant, that follows the PostgreSQL schema of a `Db` rather than `search_path`.
- [Generated columns](backlog/generated-columns.md): columns that inserts and updates must not set.
- [Read-only tables](backlog/read-only-tables.md): `readOnly: true` of a table that keeps its keys and rejects inserts, updates, and deletes.
- [Bulk inserts beyond the parameter limit](backlog/bulk-inserts-beyond-the-parameter-limit.md): `unnest` of arrays, or statements in a transaction.
- [Errors for invalid pagination parameters](backlog/pagination-input-errors.md): distinguishing bad cursors, page numbers and requested limits from programming errors.
- [Standalone null tests as sort keys](backlog/standalone-null-sort-keys.md): sorting by whether a column is null, then by other columns.
- [Ranks of `NULL` of composite columns](backlog/null-ranks-of-composite-columns.md): `isNull()` and `isNotNull()` before a composite column in the order of `after` and `before`.
- [Shorter pagination cursors](backlog/shorter-pagination-cursors.md): values by position in public URLs, with a choice of how to validate the keys.
- [Pagination cursors across PostgreSQL sessions](backlog/portable-pagination-cursors.md): cursors that keep the page boundary on connections whose settings the code does not choose, such as of a library.
- [Expressions as sort keys of `after` and `before`](backlog/expressions-as-sort-keys-of-after-and-before.md): sort keys of aggregates and related records, and an index and cursors for other expressions.
- [Index bounds of nullable sort keys](backlog/index-bounds-of-nullable-sort-keys.md): a condition of `after` that an index bounds by every column after `NULL` of a rank of `NULL` that comes first, or last after other sort keys.
- [Further capabilities of joins](backlog/further-capabilities-of-joins.md): row locks of joined sources, a record of a left join that is `null` without a match, and other kinds of joins.
- [Sorting by a relation through a join](backlog/sorting-by-a-relation-through-a-join.md): a benchmark of a join against the scalar subquery of a sort key of a relation.
- [Relations in `matches`](backlog/relations-in-matches.md): an object of a relation, as `where` takes it.
- [Helpers of a mutation in types](backlog/helpers-of-a-mutation-in-types.md): what `use` of a mutation rejects only at runtime.
- [`transform` and `map` beyond their current limits](backlog/transform-and-map-beyond-their-current-limits.md): `$select`, several helpers that call `select` and `map`, and others.
- [Records nested in the results of `map` of a helper](backlog/records-nested-in-the-results-of-map-of-a-helper.md): the fields selected before the helper in their types, and the marker of the helper that some types keep.
- [Fields selected by a helper that calls `map`](backlog/fields-after-map-of-a-helper.md): keeping their types for `after` and `before`.
- [Records of a relation at any depth](backlog/records-of-a-relation-at-any-depth.md): `WITH RECURSIVE` over a relation of a table to itself.
- [Changes in common table expressions](backlog/changes-in-common-table-expressions.md): `INSERT`, `UPDATE`, and `DELETE` in `WITH`, and rows locked there.
- [Correlated common table expressions](backlog/correlated-common-table-expressions.md): `cte` of a query that reads a row of a query around it.
- [Values before an update](backlog/values-before-an-update.md): `old` and `new` in `RETURNING` of PostgreSQL 18.
- [Statement timeout of test transactions](backlog/statement-timeout-of-test-transactions.md): opt-in `statement_timeout` and `lock_timeout` of each test level.
- [External transactions in the tests of their owner](backlog/external-transactions-in-tests-of-their-owner.md): whether `externalTransaction` takes whether its transaction counts as a transaction of `transaction`.
- [Cost of deriving query nodes](backlog/cost-of-deriving-query-nodes.md): profiling the copy and the freeze of a node by each method of a query.
- [Helper effects of their calls](backlog/helper-effects-of-their-calls.md): effects that record calls, so that types check what the runtime checks.
- [Relations of conditions in types](backlog/relations-of-conditions-in-types.md): whether types check the relations that a condition reads.
- [Aggregates by the type of their argument](backlog/aggregates-by-the-type-of-their-argument.md): an opt-in check of types that rejects an argument that PostgreSQL cannot aggregate.
- [Typed implementations of generic operators](backlog/typed-implementations-of-generic-operators.md): implementations that return their expression without `as never`.
- [`$select` as a field of a selection](backlog/select-as-a-field-of-a-selection.md): a nested query of `$select`.
- [Scalar fragments of kern-orm in pages after an offset](backlog/scalar-fragments-of-kern-orm-in-pages-after-an-offset.md): marking the other fragments known to be scalar.
- [SQL fragments of users in pages after an offset](backlog/sql-fragments-of-users-in-pages-after-an-offset.md): whether a fragment of a user keeps a page on its table.
- [Sort keys of fields that generic functions select](backlog/sort-keys-of-fields-that-generic-functions-select.md): `orderBy` takes the key of a field that a generic function adds to the selection.
- [Columns of generic tables in sources](backlog/columns-of-generic-tables-in-sources.md): `from`, `cte`, and `unionAll` take a query that selects a column of a generic table.
- [Column keys of string enums](backlog/column-keys-of-string-enums.md): a key typed as a member of a string enum told as the column of its value.
- [Members of `Object.prototype` as keys of optional fields](backlog/prototype-members-as-keys-of-optional-fields.md): an optional field of a dynamically selected column reads an inherited member, such as `toString`, that its type does not include.
- [Unions of queries of `find` and `findBy` by different keys](backlog/unions-of-queries-of-find-and-findby-by-different-keys.md): a type parameter of the key apart from the state.
- [Conditional filters of required relations in `use`](backlog/conditional-filters-of-required-relations-in-use.md): branches that differ only by a filter give one query, as they do in a helper.
- [Schema views](backlog/schema-views.md): restricted views of schemas for shared business logic.
- [Listening through `sql.listen` of postgres.js](backlog/listening-through-sql-listen-of-postgres-js.md): once postgres.js stops multiplying its attempts to listen again when a connection is lost during one.
- [Migration helpers of enums](backlog/migration-helpers-of-enums.md): changing enum types.
- [Recreating a view with its privileges](backlog/recreating-a-view-with-its-privileges.md): dropping and creating a view keeping its owner and grants, also on its columns, as `recreateFunction` does for a function.
- [Migration tests of changes outside a transaction](backlog/migration-tests-of-changes-outside-a-transaction.md): checking how the changes that run outside a transaction block treat existing rows.
- [Expected errors of a rollback](backlog/expected-errors-of-a-rollback.md): `assertDownError` of a migration test, whose migration must refuse to roll back.
- [Narrowing returned and accepted values apart](backlog/narrowing-returned-and-accepted-values-apart.md): `of<T>()` for the values that a type returns and those it accepts.
- [Branded types of columns](backlog/branded-types-of-columns.md): an opt-in `brand()` that rejects a mixed-up identifier.
- [Singleton tables whose row always exists](backlog/singleton-tables-whose-row-always-exists.md): an option of the table whose queries start in rows `one`.
- [Other vector types of pgvector](backlog/other-vector-types-of-pgvector.md): `halfvec`, `sparsevec`, and the distances of `bit`.
- [Native parameters of `postgresJsConnection`](backlog/native-parameters-of-postgres-js-connection.md): queries of Orchid with values in an external transaction.
- [Copying rows from a stream](backlog/copying-rows-from-a-stream.md): `COPY ... FROM STDIN` in a transaction, such as for restoring a backup.
- [Arrays of new types in the Orchid adapter](backlog/arrays-of-new-types-in-the-orchid-adapter.md): decoding arrays of a type that postgres.js did not see when it loaded the types, such as of an enum of the current transaction.
- [Caught local failures in the Orchid adapter](backlog/caught-local-failures-in-the-orchid-adapter.md): whether a decoding or serialization error that the application caught prevents the commit.
- [After-commit callbacks in transactions of Orchid](backlog/after-commit-callbacks-in-transactions-of-orchid.md): `afterCommit` in `runInOrchidTransaction`.
- [Nested transactions in transactions of Orchid](backlog/nested-transactions-in-transactions-of-orchid.md): recovering from a failed statement in `runInOrchidTransaction`.
- [Kern in transactions of Orchid on Bun SQL](backlog/kern-in-transactions-of-orchid-on-bun-sql.md): `runInOrchidTransaction` for a native instance of Orchid on Bun SQL.
- [External connection of node-postgres](backlog/external-connection-of-node-postgres.md): `externalTransaction` over a client of node-postgres in a transaction.
- [External transactions of Drizzle](backlog/drizzle-external-transactions.md): code of kern-db in a transaction that Drizzle owns.
- [Literals and SQL text in other projects](backlog/literals-and-sql-text-in-other-projects.md): comparing `literal` and `unsafeSql` with the functions of other libraries.
- [`literal` as an expression of `kern-orm`](backlog/literal-as-an-expression.md): an expression of the SQL literal of a value at the root, as the other functions of fragments have.
- [Sequences in the schema check](backlog/sequences-in-the-schema-check.md): `findSchemaMismatches` of the sequences of a schema.
- [Adapter of GraphQL](backlog/adapter-of-graphql.md): a separate project that resolves a GraphQL query by one query of kern-orm.
- [Scenarios to compare](backlog/scenarios-to-compare.md): how other projects handle scenarios that the comparison does not cover yet, such as errors of drivers and connections returned to the pool in a transaction.
- [Hex of `bytea` by the native methods alone](backlog/hex-of-bytea-by-the-native-methods-alone.md): `toHex` and `fromHex` of `Uint8Array` without `Buffer`, once the minimum Node.js version has them.

### Composite keys in `reorder`

- [`in` of several columns](backlog/in-of-several-columns.md): `(a, b) IN (SELECT a, b ...)`, which lets `reorder` support a composite primary key.
- [`reorder` of a composite primary key](backlog/reorder-of-a-composite-primary-key.md): `id` as the values of the columns of the key, on top of `in` of several columns.

## Without a use case

Ideas that wait for an application that needs them, or that are not planned; add a new one at the end.

- [Several records of a relation `one`](backlog/several-records-of-a-relation-one.md): an error that names the field.
- [Union of queries of several tables](backlog/union-of-queries-of-several-tables.md): one query typed from `cond ? db.foo : db.bar`.
- [Relation-aware mutations](backlog/relation-aware-mutations.md): a separate project.
- [Keys of view results](backlog/keys-of-view-results.md): declared keys for `findBy` and relations `one` targeting a view.
- [Write expression of a type](backlog/write-expression-of-a-type.md): a custom type whose parameters are written by a SQL expression of its own, such as `ST_GeomFromGeoJSON($1)`.
- [Types of result columns](backlog/types-of-result-columns.md): checking the OID of each result column against the type of its field once per result, which catches a column whose type changed apart from its table declaration.
- [Columns of rows of SQL text from a query](backlog/columns-of-rows-of-sql-text-from-a-query.md): `WITH ${s} AS ${query}`, whose rows `s` have the columns of the query.
- [Columns of declared rows in results](backlog/columns-of-declared-rows-in-results.md): `columnsOf` of rows of `rowsOf`, for the record of each row that a statement returns from a common table expression.
- [Migration helpers of other objects](backlog/migration-helpers-of-other-objects.md): reversible helpers for schemas, materialized views, domains, composite types, roles, privileges, and row-level security, and the renames and constraint triggers that the trigger helpers lack.
- [Dry runs of migrations](backlog/dry-runs-of-migrations.md): printing the SQL of the pending migrations without running it.
- [Changed applied migrations](backlog/changed-applied-migrations.md): detecting an applied migration that has changed since it was applied.
- [Hooks of mutations](backlog/hooks-of-mutations.md): code of a table that runs before or after each insert, update, or delete.
- [`MERGE` statements](backlog/merge-statements.md): the rows of a source merged into a table.
- [Validation schemas of tables](backlog/validation-schemas-of-tables.md): schemas of a validation library, such as Zod, for the records of a table.
- [Generated test data](backlog/generated-test-data.md): records with fake values for tests or seeds.
- [Other runtimes](backlog/other-runtimes.md): Deno and runtimes of edge functions.
- [Read replicas](backlog/read-replicas.md): reads sent to replicas, and writes to the primary.
- [Backfill of added columns](backlog/backfill-of-added-columns.md): filling the rows of a new column from other columns by an `UPDATE`, which `initialDefault` cannot do.
- [`assumeNotNull` of queries](backlog/assume-not-null-of-queries.md): an assertion that the value of a query is never `NULL`, without `expr`.
- [`reorder` of queries of a schema](backlog/reorder-of-queries-of-a-schema.md): the `Db` as an option, for code without a `Db`.
- [Table variants](backlog/table-variants.md): a query of a table that runs against a variant, such as one with a different physical name.
- [`$externalTransaction` of a `Db`](backlog/external-transactions-of-a-db.md): an external transaction of a `Db` that checks the database of a function in its callback.
- [Sessions inside a session](backlog/sessions-inside-a-session.md): a session that joins the enclosing one, with settings of its own that it restores.
- [`$openSession` of a `Db`](backlog/open-sessions-of-a-db.md): an open session of a `Db` that checks the database of a function in the callbacks of `run`.
- [Conditional keys of a relation `one`](backlog/conditional-keys-of-a-relation-one.md): accepting every choice between keys that are each accepted alone.
