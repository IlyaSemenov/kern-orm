# Backlog

Work not done yet, ideas, and research, one file per item, in buckets by importance.
Within Next and Later, items run roughly from the most important; the order is a loose hint, not a plan.

## Next

- [JSON operators](json-operators.md): `->`, `->>`, and functions of JSON paths typed by the shape.
- [Updating records with values of each](updating-records-with-values-of-each.md): `UPDATE ... FROM (VALUES ...)` matched by a key.
- [Through and many-to-many relations](through-and-many-to-many-relations.md): relations through other relations and through a join table.
- [Empty changes and `none()`](empty-changes-and-none.md): `upsert` without values and `insertMany` without records that change nothing, and queries known to be empty without a statement.
- [Computed columns](computed-columns.md): columns defined as expressions, and fields computed at runtime.
- [Unions and common table expressions](unions-and-common-table-expressions.md): `UNION ALL`, `WITH`, and derived sources.
- [Moving from rake-db](moving-from-rake-db.md): recording the first migration as applied on a schema that rake-db built, after a check of its applied versions.
- [Writing and checking a baseline](writing-and-checking-a-baseline.md): a command that creates the baseline of a history, and `verifyMigrations` comparing it with the migrations that it replaces.
- [Features of the comparison matrix](features-of-the-comparison-matrix.md): rows of the documented features of the Kern libraries and of the features that they lack, reviewed for every project, starting with migrations.

## Later

- [Arithmetic of dates and intervals](arithmetic-of-dates-and-intervals.md): `+` and `-` of dates, times, and intervals, whose operands and results differ in type.
- [Irreversible migrations in verification](irreversible-migrations-in-verification.md): migrations whose `down` cannot restore the structure, such as of an added enum value.
- [Upsert](upsert.md): telling an inserted row from an updated one, partial unique indexes, and a condition of the update.
- [Scopes and soft delete](scopes-and-soft-delete.md): predicates that a table applies to its queries, and `delete` that sets a column.
- [Concatenation of text](concatenation-of-text.md): `||`, and `concat` and `concat_ws`, which skip `NULL`, such as of a full name.
- [Inserting the records of a query](inserting-the-records-of-a-query.md): `INSERT ... SELECT`.
- [Queries repeated in a statement](queries-repeated-in-a-statement.md): a key of groups that holds a query, in `HAVING` and `ORDER BY`.
- [Parameters of keys without `param`](parameters-of-keys-without-param.md): binding every parameter once in a query of groups.
- [Queries in aggregates of first rows](queries-in-aggregates-of-first-rows.md): evaluating the argument only over the first rows of `distinctOn`.
- [First rows in another order](first-rows-in-another-order.md): `distinctOn` in an order that does not start with its keys.
- [First rows after the values of sort keys](first-rows-after-the-values-of-sort-keys.md): `after` and `before` of a query of `distinctOn`.
- [Other options of aggregate functions](other-options-of-aggregate-functions.md): `distinct`, `WITHIN GROUP`, and `OVER`.
- [After-commit hooks](after-commit-hooks.md): callbacks that run after the outermost commit.
- [Serializing statement recovery](serializing-statement-recovery.md): independent helpers can use `recover` in `Promise.all` within one transaction.
- [Columns of a violated unique constraint](columns-of-a-violated-unique-constraint.md): the keys of its columns on `QueryError`.
- [Integer keys of advisory locks](integer-keys-of-advisory-locks.md): beside the string keys of `$lock` and `$tryLock`.
- [Lock timeout of one statement](lock-timeout-of-one-statement.md): limit each lock wait of a parameterized statement from its first table lock, with one round trip on the pool where the driver supports it.
- [Migrating every tenant](migrating-every-tenant.md): a migration command for every schema of a target.
- [Types in the PostgreSQL schema of a `Db`](types-in-the-postgresql-schema-of-a-db.md): a cast to a type, such as an enum in the schema of each tenant, that follows the PostgreSQL schema of a `Db` rather than `search_path`.
- [Generated columns](generated-columns.md): columns that inserts and updates must not set.
- [Read-only tables](read-only-tables.md): `readOnly: true` of a table that keeps its keys and rejects inserts, updates, and deletes.
- [Long names in declarations](long-names-in-declarations.md): whether `declareTable` rejects a name of more than 63 bytes, which PostgreSQL truncates.
- [Bulk inserts beyond the parameter limit](bulk-inserts-beyond-the-parameter-limit.md): `unnest` of arrays, or statements in a transaction.
- [Errors for invalid pagination parameters](pagination-input-errors.md): distinguishing bad cursors, page numbers and requested limits from programming errors.
- [Standalone null tests as sort keys](standalone-null-sort-keys.md): sorting by whether a column is null, then by other columns.
- [Composite columns in keyset pagination](composite-sort-columns.md): distinguishing a missing value from a value with missing fields in `after` and `before`.
- [Shorter pagination cursors](shorter-pagination-cursors.md): values by position in public URLs, with a choice of how to validate the keys.
- [Pagination cursors across PostgreSQL sessions](portable-pagination-cursors.md): checking that dates and timestamps preserve the page boundary across session settings.
- [Expressions as sort keys of `after` and `before`](expressions-as-sort-keys-of-after-and-before.md): sort keys of expressions, aggregates, and related records, with values by position.
- [Index bounds of nullable sort keys](index-bounds-of-nullable-sort-keys.md): a condition of `after` that an index bounds by every column after `NULL` of a rank of `NULL` that comes first, or last after other sort keys.
- [Relations in `matches`](relations-in-matches.md): an object of a relation, as `where` takes it.
- [Helpers of a mutation in types](helpers-of-a-mutation-in-types.md): what `use` of a mutation rejects only at runtime.
- [Index in the callback of `map`](index-in-the-callback-of-map.md): the arguments of `Array.map`.
- [`map` only of records](map-only-of-records.md): rejecting a query of one value.
- [`transform` and `map` beyond their current limits](transform-and-map-beyond-their-current-limits.md): `$select`, selected fields in the callback of `orderBy` after `map`, and others.
- [Records nested in the results of `map` of a helper](records-nested-in-the-results-of-map-of-a-helper.md): the fields selected before the helper in their types, and the marker of the helper that some types keep.
- [Optional fields of an earlier `map` of a helper](optional-fields-of-an-earlier-map-of-a-helper.md): fields of the query of another type in the callback of a later `map`.
- [Records of a relation at any depth](records-of-a-relation-at-any-depth.md): `WITH RECURSIVE` over a relation of a table to itself.
- [Joins](joins.md): queries with joined tables.
- [Values before an update](values-before-an-update.md): `old` and `new` in `RETURNING` of PostgreSQL 18.
- [Statement timeout of test transactions](statement-timeout-of-test-transactions.md): opt-in `statement_timeout` and `lock_timeout` of each test level.
- [External transactions in the tests of their owner](external-transactions-in-tests-of-their-owner.md): whether `externalTransaction` takes whether its transaction counts as a transaction of `transaction`.
- [Cost of deriving query nodes](cost-of-deriving-query-nodes.md): profiling the copy and the freeze of a node by each method of a query.
- [Helper effects of their calls](helper-effects-of-their-calls.md): effects that record calls, so that types check what the runtime checks.
- [Relations of conditions in types](relations-of-conditions-in-types.md): whether types check the relations that a condition reads.
- [Aggregates by the type of their argument](aggregates-by-the-type-of-their-argument.md): types reject an argument that PostgreSQL cannot aggregate.
- [Typed implementations of generic operators](typed-implementations-of-generic-operators.md): implementations that return their expression without `as never`.
- [`$select` as a field of a selection](select-as-a-field-of-a-selection.md): a nested query of `$select`.
- [Scalar fragments of kern-orm in pages after an offset](scalar-fragments-of-kern-orm-in-pages-after-an-offset.md): marking the other fragments known to be scalar.
- [SQL fragments of users in pages after an offset](sql-fragments-of-users-in-pages-after-an-offset.md): whether a fragment of a user keeps a page on its table.
- [Column keys of string enums](column-keys-of-string-enums.md): a key typed as a member of a string enum told as the column of its value.
- [Members of `Object.prototype` as keys of optional fields](prototype-members-as-keys-of-optional-fields.md): an optional field of a dynamically selected column reads an inherited member, such as `toString`, that its type does not include.
- [Unions of queries of `find` and `findBy` by different keys](unions-of-queries-of-find-and-findby-by-different-keys.md): a type parameter of the key apart from the state.
- [Conditional filters of required relations in `use`](conditional-filters-of-required-relations-in-use.md): branches that differ only by a filter give one query, as they do in a helper.
- [Schema views](schema-views.md): restricted views of schemas for shared business logic.
- [Listening through `sql.listen` of postgres.js](listening-through-sql-listen-of-postgres-js.md): once postgres.js fixes the issues that made the driver listen on a client of its own.
- [Async context of the databases of external transactions](async-context-of-external-transaction-databases.md): why each call of `runInExternalTransaction` grows the async context of the caller on Node.js, and how to bound it.
- [Migration helpers of enums](migration-helpers-of-enums.md): changing enum types.
- [Recreating a view with its privileges](recreating-a-view-with-its-privileges.md): dropping and creating a view keeping its owner and grants, also on its columns, as `recreateFunction` does for a function.
- [Changes outside a transaction in verification](changes-outside-a-transaction-in-verification.md): checking the changes that run outside a transaction block.
- [`undefined` rejected in filters by types](undefined-rejected-in-filters-by-types.md): an error for a value of `where` that can be `undefined`, also without `exactOptionalPropertyTypes`.
- [Narrowing returned and accepted values apart](narrowing-returned-and-accepted-values-apart.md): `of<T>()` for the values that a type returns and those it accepts.
- [Branded types of columns](branded-types-of-columns.md): an opt-in `brand()` that rejects a mixed-up identifier.
- [Singleton tables whose row always exists](singleton-tables-whose-row-always-exists.md): an option of the table whose queries start in rows `one`.
- [Other vector types of pgvector](other-vector-types-of-pgvector.md): `halfvec`, `sparsevec`, and the distances of `bit`.
- [Orchid transaction interoperability](orchid-transaction-interop.md): shared transaction ownership, legacy codecs, and test isolation for gradual migration.
- [Native savepoints of external transactions](native-savepoints-of-external-transactions.md): nested levels in `sql.savepoint` of postgres.js, which recover from a failed statement.
- [Native parameters of `postgresJsConnection`](native-parameters-of-postgres-js-connection.md): queries of Orchid with values in an external transaction.
- [External connection of node-postgres](external-connection-of-node-postgres.md): `externalTransaction` over a client of node-postgres in a transaction.
- [External transactions of Drizzle](drizzle-external-transactions.md): code of kern-db in a transaction that Drizzle owns.
- [Literals and SQL text in other projects](literals-and-sql-text-in-other-projects.md): comparing `literal` and `unsafeSql` with the functions of other libraries.
- [`literal` as an expression of `kern-orm`](literal-as-an-expression.md): an expression of the SQL literal of a value at the root, as the other functions of fragments have.
- [Sequences in the table check](sequences-in-the-table-check.md): `findTableMismatches` of the sequences of a schema.
- [Releases of a dependent for a new minor version](releases-of-a-dependent-for-a-new-minor-version.md): a minor rather than a patch of a dependent whose range a new minor version leaves.
- [Scenarios to compare](scenarios-to-compare.md): how other projects handle scenarios that the comparison does not cover yet, such as errors of drivers and connections returned to the pool in a transaction.

### Composite keys in `reorder`

- [`in` of several columns](in-of-several-columns.md): `(a, b) IN (SELECT a, b ...)`, which lets `reorder` support a composite primary key.
- [`reorder` of a composite primary key](reorder-of-a-composite-primary-key.md): `id` as the values of the columns of the key, on top of `in` of several columns.

## Without a use case

Ideas that wait for an application that needs them, or that are not planned.

- [Several records of a relation `one`](several-records-of-a-relation-one.md): an error that names the field.
- [Union of queries of several tables](union-of-queries-of-several-tables.md): one query typed from `cond ? db.foo : db.bar`.
- [Relation-aware mutations](relation-aware-mutations.md): a separate project.
- [Keys of view results](keys-of-view-results.md): declared keys for `findBy` and relations `one` targeting a view.
- [Write expression of a type](write-expression-of-a-type.md): a custom type whose parameters are written by a SQL expression of its own, such as `ST_GeomFromGeoJSON($1)`.
- [Types of result columns](types-of-result-columns.md): checking the OID of each result column against the type of its field once per result, which catches a column whose type changed apart from its table declaration.
- [Columns of declared rows in results](columns-of-declared-rows-in-results.md): `columnsOf` of rows of `rowsOf`, for the record of each row that a statement returns from a common table expression.
- [Migration helpers of other objects](migration-helpers-of-other-objects.md): reversible helpers for schemas, materialized views, domains, composite types, roles, privileges, and row-level security, and the renames and constraint triggers that the trigger helpers lack.
- [Dry runs of migrations](dry-runs-of-migrations.md): printing the SQL of the pending migrations without running it.
- [Checking applied migrations](checking-applied-migrations.md): detecting applied migrations that have changed and a database whose structure has drifted from its migrations.
- [Conditions of relations](conditions-of-relations.md): a condition declared once on a relation, which every query through it applies, such as for the published posts of a user.
- [Operators of arrays and of full-text search](operators-of-arrays-and-text-search.md): `@>`, `<@`, and `&&` of arrays, and `tsvector`, `tsquery`, and `@@`.
- [Hooks of mutations](hooks-of-mutations.md): code of a table that runs before or after each insert, update, or delete.
- [`MERGE` statements](merge-statements.md): the rows of a source merged into a table.
- [Validation schemas of tables](validation-schemas-of-tables.md): schemas of a validation library, such as Zod, for the records of a table.
- [Options of transactions](options-of-transactions.md): read-only and deferrable transactions, and the role and settings of a transaction.
- [Query logging](query-logging.md): the statements of queries with their parameters and durations.
- [Execution of queries](execution-of-queries.md): prepared statements, streaming of results, cancelling queries, and cached results.
- [Generated test data](generated-test-data.md): records with fake values for tests or seeds.
- [Other runtimes](other-runtimes.md): Deno and runtimes of edge functions.
- [Read replicas](read-replicas.md): reads sent to replicas, and writes to the primary.
- [Backfill of added columns](backfill-of-added-columns.md): filling the rows of a new column from other columns by an `UPDATE`, which `initialDefault` cannot do.
- [`assumeNotNull` of queries](assume-not-null-of-queries.md): an assertion that the value of a query is never `NULL`, without `expr`.
- [`reorder` of queries of a schema](reorder-of-queries-of-a-schema.md): the `Db` as an option, for code without a `Db`.
- [Table variants](table-variants.md): a query of a table that runs against a variant, such as one with a different physical name.
- [`$externalTransaction` of a `Db`](external-transactions-of-a-db.md): an external transaction of a `Db` that checks the database of a function in its callback.
- [Sessions inside a session](sessions-inside-a-session.md): a session that joins the enclosing one, with settings of its own that it restores.
- [`$openSession` of a `Db`](open-sessions-of-a-db.md): an open session of a `Db` that checks the database of a function in the callbacks of `run`.

## Keeping the backlog

- Give each item a file of its own with its preliminary decisions and open questions, and list it in this index under the bucket of its importance with a short summary.
- In Next and Later, add a new item where its importance roughly fits, without reordering other items to place it exactly.
  In Without a use case, add it at the end.
- Group the items of one piece of work that build on each other in a subsection of the bucket of its first item, in the order of the work.
- Delete an item, its file and its line in this index, once it is done, moving its lasting contracts to [architecture/](../architecture/README.md), or once it is decided against, moving the decision to [decisions/](../decisions/README.md).
  Update every row of the comparison matrices, [of the ORM](../docs/.vitepress/comparison/orm.ts) and [of migrations](../docs/.vitepress/comparison/migrations.ts), whose cell of the Kern library links the item.
