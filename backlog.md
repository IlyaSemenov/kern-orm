# Backlog

Work to do, ideas, and questions to research, one file per item, in buckets by importance.
Within Release 1.0, Next, and Later, items run roughly from the most important; the order is a loose hint, not a plan.
Items of one piece of work that build on each other form a subsection of the bucket of their first item.

## Release 1.0

Work whose result may break code that works with the current versions, to settle before the packages reach 1.0, unless the compatibility policy of 1.x lets a minor version make the change.
It also holds the work of the release itself, which comes last.

- [Contract of exported types](backlog/contract-of-exported-types.md): which exported types, such as the parts of the query state, users may write, and which may change in a minor version.
- [`map` only of records](backlog/map-only-of-records.md): whether `map` rejects a query of one value, which `transform` converts.
- [Index in the callback of `map`](backlog/index-in-the-callback-of-map.md): the arguments of `Array.map`, which a callback with a second parameter, such as `parseInt`, then receives.
- [`undefined` rejected in filters by types](backlog/undefined-rejected-in-filters-by-types.md): an error for a value of `where` that can be `undefined`, also without `exactOptionalPropertyTypes`, which rejects code that type-checks today, even when the value is never `undefined` at runtime.
- [Extension points of kern-db](backlog/extension-points-of-kern-db.md): how drivers, executors, and external connections that users write gain an operation in a minor version without ignoring it silently.
- [Statements skipped for a known result](backlog/statements-skipped-for-a-known-result.md): whether a filter of `FALSE`, such as of `in([])`, skips the statement, which drops the statement triggers that an update with values or a delete fires today.
- [Long names in declarations](backlog/long-names-in-declarations.md): whether `declareTable` rejects a name of more than 63 bytes, which PostgreSQL truncates.
- [Releasing 1.0](backlog/releasing-1-0.md): the compatibility policy of 1.x, a review of the public contract, and the last 0.x versions run in applications.

## Next

- [JSON operators](backlog/json-operators.md): `->`, `->>`, and functions of JSON paths typed by the shape.
- [Updating records with values of each](backlog/updating-records-with-values-of-each.md): `UPDATE ... FROM (VALUES ...)` matched by a key.
- [Through and many-to-many relations](backlog/through-and-many-to-many-relations.md): relations through other relations and through a join table.
- [Empty changes](backlog/empty-changes.md): `upsert` without values that keeps an existing record or inserts a missing one with its defaults, and `insertMany` without records that changes nothing.
- [Computed columns](backlog/computed-columns.md): columns defined as expressions, and fields computed at runtime.
- [Unions and common table expressions](backlog/unions-and-common-table-expressions.md): `UNION ALL`, `WITH`, and derived sources.
- [Tagged unions of queries](backlog/tagged-unions-of-queries.md): `UNION ALL` of queries of different fields, tagged by the key of each, sorted and paginated together, such as a feed of messages and events.
- [Writing and checking a baseline](backlog/writing-and-checking-a-baseline.md): a command that creates the baseline of a history, and `verifyMigrations` comparing it with the migrations that it replaces.
- [Features of the comparison matrix](backlog/features-of-the-comparison-matrix.md): rows of the documented features of the Kern libraries and of the features that they lack, reviewed for every project, starting with migrations.

### Adopting a schema of another migrator

- [Adopting a schema of another migrator](backlog/adopting-a-schema-of-another-migrator.md): a first migration that builds the schema on a new database, and on one that another migrator, SQL scripts, and manual changes built only checks its structure, and writing that migration from a dump.
- [Checking a database for drift](backlog/checking-a-database-for-drift.md): a command that reports the objects of a database that its applied migrations did not build or built otherwise, such as an index added by hand.
- [Moving from rake-db](backlog/moving-from-rake-db.md): recognizing a schema of rake-db in the first migration, and checking its applied versions.

## Later

- [Arithmetic of dates and intervals](backlog/arithmetic-of-dates-and-intervals.md): `+` and `-` of dates, times, and intervals, whose operands and results differ in type.
- [Irreversible migrations in verification](backlog/irreversible-migrations-in-verification.md): migrations whose `down` cannot restore the structure, such as of an added enum value.
- [Upsert](backlog/upsert.md): telling an inserted row from an updated one, partial unique indexes, and a condition of the update.
- [Scopes and soft delete](backlog/scopes-and-soft-delete.md): predicates that a table applies to its queries, and `delete` that sets a column.
- [Concatenation of text](backlog/concatenation-of-text.md): `||`, and `concat` and `concat_ws`, which skip `NULL`, such as of a full name.
- [Inserting the records of a query](backlog/inserting-the-records-of-a-query.md): `INSERT ... SELECT`.
- [Queries repeated in a statement](backlog/queries-repeated-in-a-statement.md): a key of groups that holds a query, in `HAVING` and `ORDER BY`.
- [Parameters of keys without `param`](backlog/parameters-of-keys-without-param.md): binding every parameter once in a query of groups.
- [Queries in aggregates of first rows](backlog/queries-in-aggregates-of-first-rows.md): evaluating the argument only over the first rows of `distinctOn`.
- [First rows in another order](backlog/first-rows-in-another-order.md): `distinctOn` in an order that does not start with its keys.
- [First rows after the values of sort keys](backlog/first-rows-after-the-values-of-sort-keys.md): `after` and `before` of a query of `distinctOn`.
- [Other options of aggregate functions](backlog/other-options-of-aggregate-functions.md): `distinct`, `WITHIN GROUP`, and `OVER`.
- [After-commit hooks](backlog/after-commit-hooks.md): callbacks that run after the outermost commit.
- [Serializing statement recovery](backlog/serializing-statement-recovery.md): independent helpers can use `recover` in `Promise.all` within one transaction.
- [Columns of a violated unique constraint](backlog/columns-of-a-violated-unique-constraint.md): the keys of its columns on `QueryError`.
- [Integer keys of advisory locks](backlog/integer-keys-of-advisory-locks.md): beside the string keys of `$lock` and `$tryLock`.
- [Lock timeout of one statement](backlog/lock-timeout-of-one-statement.md): limit each lock wait of a parameterized statement from its first table lock, with one round trip on the pool where the driver supports it.
- [Migrating every tenant](backlog/migrating-every-tenant.md): a migration command for every schema of a target.
- [Types in the PostgreSQL schema of a `Db`](backlog/types-in-the-postgresql-schema-of-a-db.md): a cast to a type, such as an enum in the schema of each tenant, that follows the PostgreSQL schema of a `Db` rather than `search_path`.
- [Generated columns](backlog/generated-columns.md): columns that inserts and updates must not set.
- [Read-only tables](backlog/read-only-tables.md): `readOnly: true` of a table that keeps its keys and rejects inserts, updates, and deletes.
- [Bulk inserts beyond the parameter limit](backlog/bulk-inserts-beyond-the-parameter-limit.md): `unnest` of arrays, or statements in a transaction.
- [Errors for invalid pagination parameters](backlog/pagination-input-errors.md): distinguishing bad cursors, page numbers and requested limits from programming errors.
- [Standalone null tests as sort keys](backlog/standalone-null-sort-keys.md): sorting by whether a column is null, then by other columns.
- [Composite columns in keyset pagination](backlog/composite-sort-columns.md): distinguishing a missing value from a value with missing fields in `after` and `before`.
- [Shorter pagination cursors](backlog/shorter-pagination-cursors.md): values by position in public URLs, with a choice of how to validate the keys.
- [Pagination cursors across PostgreSQL sessions](backlog/portable-pagination-cursors.md): checking that dates and timestamps preserve the page boundary across session settings.
- [Expressions as sort keys of `after` and `before`](backlog/expressions-as-sort-keys-of-after-and-before.md): sort keys of expressions, aggregates, and related records, with values by position.
- [Index bounds of nullable sort keys](backlog/index-bounds-of-nullable-sort-keys.md): a condition of `after` that an index bounds by every column after `NULL` of a rank of `NULL` that comes first, or last after other sort keys.
- [Relations in `matches`](backlog/relations-in-matches.md): an object of a relation, as `where` takes it.
- [Helpers of a mutation in types](backlog/helpers-of-a-mutation-in-types.md): what `use` of a mutation rejects only at runtime.
- [`transform` and `map` beyond their current limits](backlog/transform-and-map-beyond-their-current-limits.md): `$select`, selected fields in the callback of `orderBy` after `map`, and others.
- [Records nested in the results of `map` of a helper](backlog/records-nested-in-the-results-of-map-of-a-helper.md): the fields selected before the helper in their types, and the marker of the helper that some types keep.
- [Optional fields of an earlier `map` of a helper](backlog/optional-fields-of-an-earlier-map-of-a-helper.md): fields of the query of another type in the callback of a later `map`.
- [Records of a relation at any depth](backlog/records-of-a-relation-at-any-depth.md): `WITH RECURSIVE` over a relation of a table to itself.
- [Joins](backlog/joins.md): queries with joined tables.
- [Values before an update](backlog/values-before-an-update.md): `old` and `new` in `RETURNING` of PostgreSQL 18.
- [Statement timeout of test transactions](backlog/statement-timeout-of-test-transactions.md): opt-in `statement_timeout` and `lock_timeout` of each test level.
- [External transactions in the tests of their owner](backlog/external-transactions-in-tests-of-their-owner.md): whether `externalTransaction` takes whether its transaction counts as a transaction of `transaction`.
- [Cost of deriving query nodes](backlog/cost-of-deriving-query-nodes.md): profiling the copy and the freeze of a node by each method of a query.
- [Helper effects of their calls](backlog/helper-effects-of-their-calls.md): effects that record calls, so that types check what the runtime checks.
- [Relations of conditions in types](backlog/relations-of-conditions-in-types.md): whether types check the relations that a condition reads.
- [Aggregates by the type of their argument](backlog/aggregates-by-the-type-of-their-argument.md): types reject an argument that PostgreSQL cannot aggregate.
- [Typed implementations of generic operators](backlog/typed-implementations-of-generic-operators.md): implementations that return their expression without `as never`.
- [`$select` as a field of a selection](backlog/select-as-a-field-of-a-selection.md): a nested query of `$select`.
- [Scalar fragments of kern-orm in pages after an offset](backlog/scalar-fragments-of-kern-orm-in-pages-after-an-offset.md): marking the other fragments known to be scalar.
- [SQL fragments of users in pages after an offset](backlog/sql-fragments-of-users-in-pages-after-an-offset.md): whether a fragment of a user keeps a page on its table.
- [Column keys of string enums](backlog/column-keys-of-string-enums.md): a key typed as a member of a string enum told as the column of its value.
- [Members of `Object.prototype` as keys of optional fields](backlog/prototype-members-as-keys-of-optional-fields.md): an optional field of a dynamically selected column reads an inherited member, such as `toString`, that its type does not include.
- [Unions of queries of `find` and `findBy` by different keys](backlog/unions-of-queries-of-find-and-findby-by-different-keys.md): a type parameter of the key apart from the state.
- [Conditional filters of required relations in `use`](backlog/conditional-filters-of-required-relations-in-use.md): branches that differ only by a filter give one query, as they do in a helper.
- [Schema views](backlog/schema-views.md): restricted views of schemas for shared business logic.
- [Listening through `sql.listen` of postgres.js](backlog/listening-through-sql-listen-of-postgres-js.md): once postgres.js fixes the issues that made the driver listen on a client of its own.
- [Async context of the databases of external transactions](backlog/async-context-of-external-transaction-databases.md): why each call of `runInExternalTransaction` grows the async context of the caller on Node.js, and how to bound it.
- [Migration helpers of enums](backlog/migration-helpers-of-enums.md): changing enum types.
- [Recreating a view with its privileges](backlog/recreating-a-view-with-its-privileges.md): dropping and creating a view keeping its owner and grants, also on its columns, as `recreateFunction` does for a function.
- [Changes outside a transaction in verification](backlog/changes-outside-a-transaction-in-verification.md): checking the changes that run outside a transaction block.
- [Narrowing returned and accepted values apart](backlog/narrowing-returned-and-accepted-values-apart.md): `of<T>()` for the values that a type returns and those it accepts.
- [Branded types of columns](backlog/branded-types-of-columns.md): an opt-in `brand()` that rejects a mixed-up identifier.
- [Singleton tables whose row always exists](backlog/singleton-tables-whose-row-always-exists.md): an option of the table whose queries start in rows `one`.
- [Other vector types of pgvector](backlog/other-vector-types-of-pgvector.md): `halfvec`, `sparsevec`, and the distances of `bit`.
- [Orchid transaction interoperability](backlog/orchid-transaction-interop.md): shared transaction ownership, legacy codecs, and test isolation for gradual migration.
- [Native savepoints of external transactions](backlog/native-savepoints-of-external-transactions.md): nested levels in `sql.savepoint` of postgres.js, which recover from a failed statement.
- [Native parameters of `postgresJsConnection`](backlog/native-parameters-of-postgres-js-connection.md): queries of Orchid with values in an external transaction.
- [External connection of node-postgres](backlog/external-connection-of-node-postgres.md): `externalTransaction` over a client of node-postgres in a transaction.
- [External transactions of Drizzle](backlog/drizzle-external-transactions.md): code of kern-db in a transaction that Drizzle owns.
- [Literals and SQL text in other projects](backlog/literals-and-sql-text-in-other-projects.md): comparing `literal` and `unsafeSql` with the functions of other libraries.
- [`literal` as an expression of `kern-orm`](backlog/literal-as-an-expression.md): an expression of the SQL literal of a value at the root, as the other functions of fragments have.
- [Sequences in the table check](backlog/sequences-in-the-table-check.md): `findTableMismatches` of the sequences of a schema.
- [Releases of a dependent for a new minor version](backlog/releases-of-a-dependent-for-a-new-minor-version.md): a minor rather than a patch of a dependent whose range a new minor version leaves.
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
- [Columns of declared rows in results](backlog/columns-of-declared-rows-in-results.md): `columnsOf` of rows of `rowsOf`, for the record of each row that a statement returns from a common table expression.
- [Migration helpers of other objects](backlog/migration-helpers-of-other-objects.md): reversible helpers for schemas, materialized views, domains, composite types, roles, privileges, and row-level security, and the renames and constraint triggers that the trigger helpers lack.
- [Dry runs of migrations](backlog/dry-runs-of-migrations.md): printing the SQL of the pending migrations without running it.
- [Changed applied migrations](backlog/changed-applied-migrations.md): detecting an applied migration that has changed since it was applied.
- [Conditions of relations](backlog/conditions-of-relations.md): a condition declared once on a relation, which every query through it applies, such as for the published posts of a user.
- [Operators of arrays and of full-text search](backlog/operators-of-arrays-and-text-search.md): `@>`, `<@`, and `&&` of arrays, and `tsvector`, `tsquery`, and `@@`.
- [Hooks of mutations](backlog/hooks-of-mutations.md): code of a table that runs before or after each insert, update, or delete.
- [`MERGE` statements](backlog/merge-statements.md): the rows of a source merged into a table.
- [Validation schemas of tables](backlog/validation-schemas-of-tables.md): schemas of a validation library, such as Zod, for the records of a table.
- [Options of transactions](backlog/options-of-transactions.md): read-only and deferrable transactions, and the role and settings of a transaction.
- [Query logging](backlog/query-logging.md): the statements of queries with their parameters and durations.
- [Execution of queries](backlog/execution-of-queries.md): prepared statements, streaming of results, cancelling queries, and cached results.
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
