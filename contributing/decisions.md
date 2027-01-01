# Decisions

Trade-offs between designs of kern-orm: what each decision chose, the alternatives it weighed, their measured costs, and the other projects that chose an alternative.
Architecture states the chosen designs and links each decision from the contract of its design.

## Queries

Query objects, their types, and the methods that choose rows.

- [Query methods typed by `this`](decisions/queries/query-methods-typed-by-this.md): a query is covariant in its state, so comparing queries compares states.
- [State-changing methods on unions of queries](decisions/queries/state-changing-methods-on-unions.md): a union of queries of different states rejects them.
- [Query classes without a base class](decisions/queries/query-classes-without-base-class.md): each class repeats a few declarations.
- [A query as a thenable, not a `Promise`](decisions/queries/queries-not-promises.md): an awaitable query has `then`, `catch`, and `finally` and fits `PromiseLike`, rather than `Promise`, whose users attach several handlers to work that has started.
- [The members of a bound query as interfaces](decisions/queries/bound-members-as-interfaces.md): `then`, `catch`, and `finally` name interfaces, which cost less to check for each use of a helper than function types written in their conditional types, and 1 instantiation more in 66 of the other benchmarks.
- [`catch` and `finally` typed by the binding](decisions/queries/catch-and-finally-typed-by-binding.md): accessors that return `undefined` for an unbound query, rather than methods typed by `this`, which cost less to check.
- [Dynamic column keys in `select`](decisions/queries/dynamic-column-keys.md): optional fields for keys a call may omit.
- [Column keys typed as string literals](decisions/queries/string-literal-column-keys.md): a key typed as a member of a string enum is not told as the column of its value, rather than naming each field of every selection by the name of its key.
- [`"*"`, column keys, and a callback in `select`](decisions/queries/keys-before-a-callback-of-select.md): an overload for keys before a callback, one for keys with `"*"` among them, and two more for errors, rather than one that infers all arguments as one tuple, which loses the fields of a generic callback.
- [Row locks rejected by the state in types](decisions/queries/row-lock-state.md).
- [Relations in the references of callbacks](decisions/queries/relations-in-callbacks.md).
- [One parameter of `$execute` for every class of query](decisions/queries/execute-parameter.md).
- [`ResultOf` of a helper](decisions/queries/result-of-a-helper.md): one type for a record or value of a query and of a helper.
- [Choice between helpers](decisions/queries/choice-between-helpers.md): made in a callback of `use`, rather than by a signature of `use` that takes a union of helpers.
- [Values of a helper](decisions/queries/values-of-a-helper.md): a helper of `pluck` or `get` takes a query of records and replaces the selection.
- [Arrays of nodes not frozen](decisions/queries/unfrozen-node-arrays.md).
- [Comments of nested queries left out](decisions/queries/comments-of-nested-queries.md): only the query that runs a statement writes its comment.
- [`fixed` for a field of a value from code](decisions/queries/name-of-fixed.md): a function named by what the field is, rather than `literal`, which writes a value into SQL text in `kern-db`, `constant`, `jsValue`, or a plain value without a function.
- [Query methods and standalone functions](decisions/queries/methods-and-functions.md) — `orderBy` as a method and `reverseOrderBy` as a function that also works with `use`.
- [Conditional clauses without `if`](decisions/queries/conditional-clauses.md): a callback of `use` that returns either query, and `TRUE` for a condition left out, rather than a method that takes a condition and a callback.
- [Statement recovery on bound queries](decisions/queries/statement-recovery.md): one method `recover` with a check of the error, rather than a method of each condition, such as `catchUniqueViolation`, or a savepoint in `catch`.
- [Statements of a filter that is `FALSE`](decisions/queries/statements-of-a-false-filter.md): skipped for a query of rows, an update, and a delete, such as of `in([])`, rather than only for `none` or only for selects.
- [Names of sort keys](decisions/queries/names-of-sort-keys.md): a string of `orderBy` names a column before a selected field, rather than the field first, as in SQL, or columns alone.
- [Mixed sort keys](decisions/queries/mixed-sort-keys.md): overloads of `orderBy` that accept columns and callbacks together, after one for columns alone.
  Putting single-callback overloads first costs less for one callback but more for a callback and a column in separate calls.
  A final overload for columns alone points to the callback when a column key is misspelled.
- [Queries as sources](decisions/queries/queries-as-sources.md): `from(query)`, also in a join, with fields selected explicitly and without keys and relations, rather than queries with clauses in `join`, a method of the query, or one API with `WITH`.
- [Common table expressions](decisions/queries/common-table-expressions.md): `cte(query)`, a value that `from` and joins read, defined at the start of the outermost query under a name of the compiler, rather than a scope of names in the types of a query, or a definition added to each statement.
- [Unions of queries](decisions/queries/unions-of-queries.md): a function `unionAll` that returns a query over the rows, whose limit can apply inside each query too, rather than a method of a query or of a `Db`, or a function for each set operator.
- [Columns of joined sources](decisions/queries/joins.md): `join` and `leftJoin` take an object of one source, whose columns the callbacks read under `$joined`, rather than a second parameter of the callbacks, members of the references themselves, names such as `"form.name"`, or aliases of tables.
  A callback in place of the object joins a query that can read the row.
- [Rows after the values of sort keys](decisions/queries/rows-after-the-values-of-sort-keys.md): `after` and `before`, filters by an object of values under the keys of columns and selected fields, checked against the order at the call, rather than positional values, an order tracked by types, a condition built at lowering, or a method of pages with cursors; an explicit rank of `NULL` in `orderBy`, rather than one that `after` adds; sort keys of one direction compared as rows and the others as alternatives after a bound.
- [Typing functions that take list queries](decisions/queries/functions-of-list-queries.md): the documented signature with `ListQueryState`, rather than a function such as `defineQueryTransform`, which loses the record or the binding of the query or takes the result as an interface that reads the row from `this`.
- [Names of the relations of a query](decisions/queries/names-of-relations.md): `relationNamesOf` returns strings, and `RelationNameOf` types the names that callers give, rather than an array of the names in the type of the query; `RelatedQueryOf` types the query of one relation, rather than a type of all the references of a callback.
- [Pages of a list](decisions/queries/pages-of-a-list.md): PostgreSQL text alongside mapped items, value-based cursors, and lazy queries unless totals require execution.

## Filters and expressions

Filters, queries in expressions, and SQL fragments.

- [Filter of `where` as a conditional type](decisions/expressions/where-filter-type.md): it types literals of a callback by their columns.
- [One signature of `in`](decisions/expressions/in-signature.md).
- [`expr` of a query of one value](decisions/expressions/expr-of-queries.md): the operators of a query value come from an expression, not from methods of the query.
- [The `valueType` part of the state](decisions/expressions/value-type-part.md).
- [`identifier` as a function of its own](decisions/expressions/identifier-function.md).
- [`joinSql` as a function of its own](decisions/expressions/join-sql-function.md): rather than `sql.join`, with an empty array rejected when it is called rather than joined into empty SQL.
- [Raw SQL operands](decisions/expressions/raw-sql-operands.md): a runtime type to read a fragment, `assumeNotNull()` to assert only its nullability, and no type argument on `sql` or `joinSql`.
- [`assumeNotNull` of expressions](decisions/expressions/assumed-nullability.md): an assertion by a function, rather than types narrowed by the filter of a query or a method of every expression.
- [`cast` as a function](decisions/expressions/cast-function.md): rather than a method of every expression or an operator of JSON for each type; also when types leave `null` out of the result.
- [`positionIn` of an expression and a list](decisions/expressions/position-in-a-list.md): a function that gives a sort key, rather than `findMany` of a list of keys, a method of a query that filters and sorts by a list, a method of an expression, or a join of the list.
- [Fragments of `kern-db` in the templates of `kern-orm`](decisions/expressions/fragments-of-both-packages.md): interpolation goes one way, with `SqlPart` for a part of either kind, rather than a template of `kern-db` that takes expressions or one type of both.
- [`literal` of a value and `unsafeSql` of text](decisions/expressions/literal-and-unsafe-sql.md): numbers as numeric constants and strings as `quote_literal` writes them, rather than quoted numbers, and text that the name marks as unchecked, rather than `rawSql` or a function of keywords.
- [`matches` checks its object by its own keys](decisions/expressions/matches-checks-own-keys.md).
- [Recognizing an operand by one lookup](decisions/expressions/operand-recognition.md).
- [Operand of an object condition read from the column type](decisions/expressions/object-condition-operand.md).
- [`undefined` in an object condition](decisions/expressions/undefined-in-object-conditions.md): `where` rejects it, and `whereDefined` leaves it out.
- [Relations in object conditions](decisions/expressions/relations-in-object-conditions.md): an object condition that some related record matches, rather than operators such as `some` and `every`, `null` for no record, or any condition.
- [Result of arithmetic of the type of the expression](decisions/expressions/arithmetic-result-type.md): not read from the types of both operands.
- [Changes of JSON properties](decisions/expressions/changes-of-json-properties.md): `set` and `remove` of `jsonb`, whose types take what fits every member of the shape, rather than any key of a member, a merge of an object, or a SQL expression as the value.
- [JSON `null` of a property as `NULL`](decisions/expressions/json-null-of-a-property.md): by `nullif` around `->`, rather than a JSON `null` value read as `null`, value conversions that track it in types, or the marker `jsonNull`.
- [Name of the negative inner product](decisions/expressions/negative-inner-product.md): `negativeInnerProduct` of the value of `<#>`, rather than `innerProduct` or `maxInnerProduct`.

## Aggregates and groups

- [The `aggregate` part of the state](decisions/aggregates/aggregate-part-of-state.md).
- [State of an aggregate of a callback](decisions/aggregates/aggregate-state-of-callbacks.md).
- [Keys of `groupBy` name columns](decisions/aggregates/group-keys-name-columns.md).
- [One callback type of `having`](decisions/aggregates/having-callback-parameters.md).
- [Nullability of aggregates in groups](decisions/aggregates/aggregate-nullability-in-groups.md): direct aggregates keep only argument nullability, with an ownership check.
- [The `fieldTypes` part of the state](decisions/aggregates/field-types-part.md): deferred, typed by the types of the fields rather than by their decoded values.

## Converting results

- [Record width for decoding](decisions/results/record-width.md): compute it once per result and pass it to the row decoder.
- [`map` of a query of values](decisions/results/map-of-values.md): applies as to records, rather than leaving values, or one value, to `transform`.
- [Arguments of the callback of `map`](decisions/results/arguments-of-map.md): those of `Array.map`, rather than the row alone or the row with its index.
- [`map` without a part of the state of its own](decisions/results/map-state.md).
- [The marker of a query of `transform`](decisions/results/transformed-member.md).
- [Fields kept by `map` of a helper](decisions/results/fields-kept-by-map-of-a-helper.md): told by the type of what its callback returns, rather than by a method that adds fields.
- [Records nested by `map` of a helper](decisions/results/records-nested-by-map-of-a-helper.md): without the marker of the helper within a few levels of object literals, arrays, and tuples, where the helper is applied to a query whose records lack it, rather than in its effect or at any depth.
- [Key of the marker of a helper](decisions/results/key-of-the-marker-of-a-helper.md): a well-known symbol of JavaScript, which declarations name, rather than a symbol that the package declares globally, whose name is clearer, a unique symbol that it does not declare globally, or a string.

## Mutations

- [Changes of the state of a mutation](decisions/mutations/mutation-state-changes.md).
- [Overloads of `update`](decisions/mutations/update-overloads.md).
- [No guaranteed order of the rows of `insertMany`](decisions/mutations/order-of-inserted-rows.md).
- [Actions of a conflict as methods of `onConflict`](decisions/mutations/conflict-actions.md).
- [Types of `upsert`](decisions/mutations/upsert-types.md): the state of `find` as an interface, and values of a mapped type of their own.
- [Upsert without values and `doSelect` by `DO SELECT`](decisions/mutations/upsert-without-values.md): rather than an update of the key to itself, and by a select after `DO NOTHING` as a statement of its own before PostgreSQL 19.
- [Update without values as a select without a lock](decisions/mutations/update-without-values.md).
- [Defaults of kern-orm added when the insert runs](decisions/mutations/runtime-defaults-when-the-insert-runs.md).
- [Defaults of updates only beside other assignments](decisions/mutations/defaults-of-updates.md): an update without values touches no record, and an explicit value wins.
- [No queries or expressions for nullable keys of `upsert`](decisions/mutations/nullable-keys-of-upsert.md): rejected at runtime, although some of them are never `NULL`; `upsert` by a key of the records that are not deleted also rejects a time of deletion.
- [Queries that require their row as values](decisions/mutations/queries-that-require-their-row.md): a column that is not nullable takes a query by its rows mode, rather than by a mark that its row exists.
- [Soft delete](decisions/mutations/soft-delete.md): `includeDeleted` and `onlyDeleted` choose the records, and `delete({ hard: true })` deletes their rows, rather than the methods `hardDelete`, `restore`, and `purge`.
- [An increment as an operator](decisions/mutations/increment-as-an-operator.md): `add` in the callback of `update` rather than `increment`.

## Queries of SQL text

- [Columns of SQL text checked after the statement](decisions/sql-queries/columns-of-sql-text.md).
- [Indexing wide result column lookups](decisions/sql-queries/result-column-lookup.md): scans for small lookups, an index of selected names for larger ones, resolved once per result.
- [Result columns of a record named by its fragment](decisions/sql-queries/result-columns-of-records.md): rather than read by the names of the columns of the table or by position.
- [Values of the columns of a record told by key](decisions/sql-queries/values-of-columns-by-key.md): a key has the values of every column of the list that names it, rather than of the column at the position that guarantees it or of the columns whose keys overlap its names.
- [Return type of `columnsOf` kept out of inference](decisions/sql-queries/columns-of-return-type.md): `NoInfer`, rather than a plain return type, which a call in a field of `select` also infers the columns from, or two overloads.
- [Aliases of tables in SQL text](decisions/sql-queries/aliases-of-tables.md): `aliasOf`, a function whose alias has the references to the columns as its properties and gives `columnsOf` the alias, rather than a method `as` of a table, references under a member, or an `alias` option of `columnsOf`.
- [Bare names of columns in SQL text](decisions/sql-queries/bare-names-of-columns.md): `columnNameOf` of a reference to a column of a table of `aliasOf` or of rows of `rowsOf`, rather than a reference rendered by its place in the text, a member of the alias, a function of a table and a key, a name typed as a string on every declared column, or the name `nameOf`.
- [Named rows of SQL text](decisions/sql-queries/rows-of-sql-text.md): `declareRows` and `rowsOf`, a declaration of the columns and a function that names them, rather than one function of a table with extra columns, a view under an alias, an overload or an option of `aliasOf`, one type of a table under an alias and of named rows, or `columnsOf` building the list of `RETURNING`.
- [`RecordOf` of the columns of a record](decisions/sql-queries/record-of-columns.md): a type of its own in `kern-db`, rather than `ResultOf` of both packages, whose tried forms reject passing a record of generic columns from kern-orm to `kern-db`, or a type of any field of `select`.
- [A missing row told by the key columns](decisions/sql-queries/missing-row-by-key-columns.md): the columns of a record that is `null` without its row include their key or name the columns that tell a missing row in `by`.
- [`queryOn` of an executor of statements](decisions/sql-queries/query-on-an-executor.md): a function that returns the template of a driver, a connection, or a wrapper of `execute`, rather than a method of a fragment, `query` of `Driver` and `Connection`, or a `Database` over each of them.
- [`$queryOn` of a `Db`](decisions/sql-queries/query-of-a-db-on-an-executor.md): the template of `$query` on an executor, rather than a method of a query of SQL text that replaces its executor, a `Db` bound over an executor, or a `queryOn` of `kern-orm` that compiles by the `Db` of its tables.
- [`query` of a `Database` as a property](decisions/sql-queries/query-of-a-database-as-a-property.md): of the type `SqlQueryTemplate` that `queryOn` returns, rather than a method, which an implementation of `Database` could declare with narrower parameters, and a subclass could override with a method.

## SQL generation

Lowering and the statements that the compiler builds, apart from nested rows.

- [Lowering visits every node](decisions/sql/lowering-visits-every-node.md).
- [Parameters of casts bound once in a statement](decisions/sql/parameters-of-casts.md): in every statement, by the identity of the cast, rather than at each place or only in a query of groups.
- [Quoted names not cached](decisions/sql/quoted-names-not-cached.md): quoted on every call, rather than once into a `Map` or a declaration.
- [Keys of fields read by a read expression](decisions/sql/keys-of-read-fields.md): a query sorts and groups by the value itself, through a derived source where a clause takes the value from its projection, rather than by the position of the field, by a repeated expression, or rejecting the query.

## Nested rows

The SQL that loads nested queries and relations.

- [Nested queries as scalar subqueries](decisions/nested-rows/nested-queries-as-scalar-subqueries.md): rather than `LATERAL` joins.
- [Pages and first rows from derived sources](decisions/nested-rows/pages-from-derived-sources.md).
- [Nested aggregate queries unpacked](decisions/nested-rows/nested-aggregates-unpacked.md).
- [Packed rows as positional arrays](decisions/nested-rows/packed-rows-as-arrays.md).
- [Columns of packed rows cast to `text`](decisions/nested-rows/packed-scalars.md): by a function of the type of the column, rather than by `format` of every value.
- [Rows packed over the source of their query](decisions/nested-rows/packing-over-the-source.md): where the query does not need a derived source of its rows, rather than always over one, or also with a limit of one row.
- [`OFFSET 0` only on sources of scalar expressions](decisions/nested-rows/offset-barrier.md).
- [Sort keys of packed rows](decisions/nested-rows/sort-keys-of-packed-rows.md): rather than `row_number()`.

## Types

- [Values narrowed in types by `of`](decisions/types/narrowed-values.md): rather than by a list of values at runtime.
- [Nullability read from the accepted values](decisions/types/nullability-of-accepted-values.md): rather than kept apart from the values in types and expressions, which only a type of `transformWithNull` does, or also read from the parameter of `encode`.
- [One name for the types of both packages](decisions/types/type-names-of-both-packages.md): `Type` and `defineType` in `kern-db` and `kern-orm`, rather than `Codec` or `SqlType` in `kern-db`.
- [Members of the type of `kern-db` declared again in the type of the ORM](decisions/types/db-type-members-of-a-type.md): rather than inherited from `Type` of `kern-db` or shared through a higher-kinded type.
- [Conversions of `NULL` by a type](decisions/types/conversions-of-null.md): `transformWithNull` of four optional functions, the last change of the values of a type, rather than rules of constants, one function of each way, a method of each function, options of `transform`, or an overload of `nullable`.
- [Separate JSON types for the `jsonNull` marker](decisions/types/json-null-marker.md): `jsonWithJsonNull` and `jsonbWithJsonNull`, which return and take a top-level JSON `null` value as `jsonNull`, rather than an option of `of`, a method of the JSON types, a helper for `transform`, a marker of the application, or a marker object.
- [Read expression declared by a type](decisions/types/read-expression-of-a-type.md): as SQL text that its `decode` reads the result of, rather than an option of the columns of a record, a second decoder of a built-in type, or a function of `sql` fragments.
- [Composite types marked by an option](decisions/types/composite-types.md): `composite: true` of `defineType`, with which queries cast the parameters that they compare, rather than a cast to every type of `defineType`, `CASE` that takes the type from the column, or `param` in each comparison.
- [Decoding quoted array elements in slices](decisions/types/quoted-array-elements.md).
- [Reusing PostgreSQL date and time fields](decisions/types/decoding-dates.md).
- [`timestamptzPortable` read as the JSON text of its UTC timestamp](decisions/types/portable-timestamptz-read-as-json-text.md): a type that users choose reads by `to_jsonb` of the timestamp at a zero interval, rather than by the epoch of `extract`, which rounds the largest instant up, by `to_char`, which is `NULL` for the infinities, or as the read of `timestamptz` itself.
- [Hex of `bytea` converted by the runtime](decisions/types/hex-of-bytea.md): by the native hex methods of `Uint8Array`, or by `Buffer` where the runtime lacks them, rather than by a loop of JavaScript, by `Buffer` alone, or by `Buffer` writing into the result without a copy.

## Tables and schemas

- [Declarations of PostgreSQL objects](decisions/schemas/declarations-of-database-objects.md): `declareTable`, `declareView`, and `declareSequence` state what queries rely on, apart from the definitions that the migrator creates objects of, rather than `define` for both, `declare` in the migrator, or qualified names.
- [PostgreSQL schema of a table](decisions/schemas/postgresql-schema-of-a-table.md): an option of the declaration, rather than statements over tables of several Dbs, a qualified name such as `"billing.invoice"`, or a function that returns the schema.
- [PostgreSQL schema of an enum](decisions/schemas/postgresql-schema-of-an-enum.md): an enum named without a schema is in that of the `Db`, rather than in `search_path` or by an explicit option of the type.
- [Column naming conventions of the table factory](decisions/schemas/column-naming-conventions.md).
- [Physical names of declared columns](decisions/schemas/physical-names-of-declared-columns.md): a column of a declared table or view holds its name there, and another declaration of a table or view names it again by its key, rather than a name kept in every declaration, only a name of `columnName` kept, or a name read from the key of each declaration.
- [Read-only view descriptors](decisions/schemas/read-only-views.md): how the descriptor restricts writes and checks the database object.
- [Singleton tables](decisions/schemas/singleton-tables.md): an option of a table whose queries start as queries of its row.
- [Computed columns](decisions/schemas/computed-columns.md): an option of a table with a function for each column, whose expression is built on each read, rather than columns of a schema that read relations, a callback of all of them, or an expression kept by the source.
- [Many-to-many relations](decisions/schemas/many-to-many-relations.md): `many` takes the join table as `through`, rather than a function of its own or relations named or chained instead of tables, and the query joins the table and gives its columns to the callbacks as `$through`, rather than testing it with `EXISTS`.
- [Conditions of relations](decisions/schemas/conditions-of-relations.md): an object of constants compared by SQL `=`, which can complete the key of a relation `one`, rather than a callback or `eq` of the type, and without `required: true`.
- [Database of the current context](decisions/schemas/database-of-the-current-context.md): a function that returns the database, which a `Db` checks only in the callbacks of its own transactions and sessions, rather than in every transaction of the async context or not at all.
- [Predicates of unique keys](decisions/schemas/predicates-of-unique-keys.md): declared with the key as `notNull` of its columns and `null` of the column of `softDelete`, rather than derived from its nullable columns or given by each query.
- [Backing of keys in the schema check](decisions/schemas/backing-of-keys.md): rules of the inference of an arbiter of `ON CONFLICT` over `pg_index`, rather than planning the insert of each key.
- [Effect of mismatches on reads in the schema check](decisions/schemas/effect-of-mismatches-on-reads.md): `affectsReads` of each mismatch, rather than a `kind` to filter by, a read-only mode of the whole check, or no mismatch of undeclared type parameters.
- [Sequences in object parts of a schema](decisions/schemas/sequences-in-object-parts.md): the types read a part without sequences as its tables, rather than splitting the keys of every part, which makes TypeScript instantiate the queries of a `Db` again.
- [Entries of `AnyDb`](decisions/schemas/entries-of-any-db.md): dynamic lookup through the table and sequence descriptor maps.

## Transactions

- [Phase of a connection failure watched on every statement](decisions/transactions/connection-failure-phase.md): through a wrapper of the connection of a transaction, rather than a flag of the driver or the rejection of the callback.
- [Sessions for statements outside a transaction](decisions/transactions/sessions.md): a level on a reserved connection, rather than a transaction that holds a lock beside the pool or access to the driver.
- [Open sessions shared by the callbacks of `run`](decisions/transactions/open-sessions.md): callbacks that join the session through the async context, a closing that waits for them, and that the database waits for, rather than statements and locks as methods of the session, a pending callback of `session`, a closing that ends the session at once, or sessions that the database closes.
- [External transactions as a level of the coordinator](decisions/transactions/external-transactions.md): a level over the connection of a transaction that other code owns, by the contract of a driver, rather than a driver that drops `BEGIN` and `COMMIT`, a target of its own in the migrator, or the query executor of the owner, with a database of the transaction alone beside it for an application without a database.
- [A thenable of a callback resolved in its level](decisions/transactions/thenables-of-callbacks.md): a query that a callback returns without awaiting it runs in the level, rather than rejecting the result, awaiting it outside the level, or wrapping every callback in an async function.
- [Callbacks after the commit that never reject the transaction](decisions/transactions/after-commit-callbacks.md): awaited one after another after the commit, and an error outside a transaction, rather than running at once there, rejecting the transaction with their errors, not waiting for them, running them together, or passing them to the owner of an external transaction at its end.
- [Callbacks of levels typed by `PromiseLike`](decisions/transactions/callback-types.md): a callback returns a bound query or another `PromiseLike` directly; the decision compares taking a value too, requiring a promise, and a thenable type of its own that costs less to check.
- [Levels of the test helpers that take turns on their connection](decisions/transactions/test-levels-that-take-turns.md): the transactions of the tested code one at a time and each statement outside a transaction in a savepoint of its own, rather than rejecting beside a running transaction, a turn for a whole request of a browser test, statements without savepoints, or truncating tables between browser tests.
- [`deferrable` ignored by nested transactions](decisions/transactions/deferrable-of-nested-transactions.md): rather than rejecting them unless their transaction is deferrable, with or without an exception for the outermost transaction of the tested code.
- [Orchid transactions as a facade over Kern](decisions/transactions/orchid-adapter.md): per-instance state projection and one transaction owner instead of independent Orchid bookkeeping.
- [Knex on a Kern database through its client and transaction classes](decisions/transactions/knex-adapter.md): Kern owns every transaction, rather than a client of `pg` over Kern or Kern on a connection of Knex, without transactions that have no callback, and with the serializers of `pg` rather than of the package.
- [Transaction control in SQL text rejected by its leading keywords](decisions/transactions/transaction-control-in-sql-text.md): in the adapters before the statement runs, by a function of `kern-db/builder`, rather than unchecked, detected after it, or checked by kern-db for every statement.

## Drivers

- [Result columns as metadata objects](decisions/drivers/result-type-oids.md): names and required PostgreSQL type OIDs together, with values kept as text.
- [Converting postgres.js raw rows as they arrive](decisions/drivers/postgres-js-row-conversion.md): retaining text rows without collecting all raw buffers.
- [Error classes of `kern-db` in drivers](decisions/drivers/error-classes-of-kern-db.md): every driver rejects with them, and a custom driver imports them at runtime, rather than define classes of its own.
- [Release decided by the driver](decisions/drivers/release-by-driver.md): by what the driver saw on the connection and the status of its transaction, rather than by a failure that the caller passes.
- [New operations of contracts as optional methods](decisions/drivers/new-operations-of-contracts.md): checked before SQL is sent, rather than an argument of an existing method, declared capabilities, or a required method.
- [Drivers recognized by their methods, databases by a brand](decisions/drivers/recognizing-drivers-and-databases.md): `isDriver` accepts a driver written by hand, and `isDatabase` only a database of `createDatabase`, of any copy of `kern-db`.
- [`QueryError` told by the conditions of PostgreSQL](decisions/drivers/error-conditions.md): one predicate for all conditions by name, without a constraint argument, and shortcuts for unique and foreign key violations with one, rather than a separate predicate for each condition, constants of the codes, or a member of `QueryError`.
- [Native parameters of the postgres.js driver](decisions/drivers/native-parameters.md): an option of the built-in driver that returns the values of a statement that postgres.js serializes, rather than a driver of the Orchid adapter, a field of every statement that every driver honors, or exported parts of the driver.
- [Orchid values serialized by postgres.js](decisions/drivers/orchid-values.md): JavaScript values in a field of the statement, rather than an operation of kern-db that encodes by the server types with a patch of postgres.js.
- [Reusing Orchid's postgres.js codecs](decisions/drivers/orchid-codecs.md): the configured registries of the client, rather than handwritten codecs.
- [Required choice of the codecs of Orchid queries](decisions/drivers/choice-of-orchid-codecs.md): a factory of the same shape for each former driver, rather than default or detected codecs, names of modes, a `createOrchidInterop` for each driver, or codecs that applications define.
- [Text results of Bun SQL](decisions/drivers/bun-sql-results.md): raw fields of unnamed statements preserve text that native decoding can lose.
- [Events of statements at the boundary of the driver](decisions/drivers/statement-events.md): a wrapper of the driver that sees every statement, rather than events of the coordinator, and `log: true` beside a handler, rather than an exported handler.
- [Listening connections of the drivers](decisions/drivers/listening-connections.md): a client of the driver's own, outside the pool, whose statements the listener of kern-db decides, rather than `sql.listen` of postgres.js or a client of the pool of node-postgres, and errors of `onNotification` and `onListening` passed to `onError` rather than thrown as uncaught.

## Migrations

- [Capabilities the migrator does not add](decisions/migrations/migrator-scope.md).
- [Changes in a transaction beside those outside one](decisions/migrations/transactional-form.md): a step keeps `up` and `down` for a transaction block, rather than a call there rejecting the migration.
- [An option that verifies changes outside a transaction](decisions/migrations/verifying-changes-outside-a-transaction.md): rather than choosing by the context of the call, leaving the check to the tests of a project, or committing each migration in a single pass.
- [Steps outside a transaction without records of progress](decisions/migrations/outside-transaction-steps.md): steps that are all safe to run again, rather than one step, steps in a transaction among them, or a record of the steps done.
- [Polling for the lock of a target outside a transaction](decisions/migrations/polling-for-the-lock.md): rather than waiting in `pg_advisory_lock` or rejecting.
- [Rejecting a call in a transaction at a stricter isolation level](decisions/migrations/strict-isolation-in-a-transaction.md): when it has migrations to run, except directly in a test transaction or fixture, rather than running from the snapshot, detecting a change since it, or rejecting also a target that is up to date.
- [Building migration scripts with SQL fragments](decisions/migrations/sql-scripts.md) records the choice of `sqlText` of `kern-db`, a tag and a function of one fragment, for rendering a step when the helper builds it and the trade-offs of a tag or a function alone, the name `script`, string-returning `quoteIdentifier` and `quoteLiteral`, fragments as steps, and compiled statements as steps.
- [Fragments as the SQL of helpers](decisions/migrations/fragments-as-sql-of-helpers.md): a string or a fragment without parameters, rather than strings of SQL alone or values of code.
- [Functions of SQL text exported by the migrator](decisions/migrations/sql-functions-of-the-migrator.md): the root of `kern-migrations` re-exports the functions of `kern-db` that build SQL without parameters, rather than migrations importing them from `kern-db` or `kern-orm/db`, an entry point `kern-migrations/db`, or every function of `kern-db`.
- [A valid index of the name counts as built](decisions/migrations/valid-index-counts-as-built.md): `createIndex` with `concurrently` completes a migration whose record failed, rather than failing on the index, keeping it with `IF NOT EXISTS`, or building it again.
- [`initialDefault` of an added column](decisions/migrations/initial-default-of-added-columns.md): a default of `ADD COLUMN` that a second `ALTER TABLE` drops, in an object of the column in place of its definition, rather than a backfill by `UPDATE`, which reads other columns but updates every row, a fourth argument of options, or `SET DEFAULT NULL` in the same statement, which keeps a `NULL` default on a column of a domain.
- [Objects to rename with a table found by their prefix](decisions/migrations/prefixed-names-of-a-renamed-table.md): `renamePrefixed` of `renameTable` reads the names of the constraints and indexes from the catalog, rather than taking a list of them or renaming them by default.
- [Rollback of `replaceView` chosen by an option](decisions/migrations/view-rollback-option.md): `rollback: "recreate"` for a change that cannot be replaced back, rather than detecting it when rollback runs.
- [Parameters of a function by name](decisions/migrations/function-parameters-by-name.md): a default and a mode as properties of an object, rather than a SQL string of the parameter that the helper reads, dropping by the name alone, or an option of defaults.
- [Definitions of views and functions as values](decisions/migrations/definitions-as-values.md): a migration exports the definition that `defineView` or `defineFunction` builds and a later migration imports it, rather than the helpers taking positional arguments, a step carrying its view or function, or a module of the versions of a view or a function.
- [Modes of triggers apart from their definitions](decisions/migrations/trigger-modes.md): `changeTriggerModes` from the modes before the change, and for application code `readTriggerModes`, which reads the modes, and `buildTriggerModesSql`, which builds the `ALTER TABLE` as SQL text, rather than a mode in the definition, a function that changes the modes on a target, or a fragment of `kern-db`.
- [`replaceFunction` as a helper of its own](decisions/migrations/replace-function-helper.md): rather than an option of `createFunction`, such as `replace: true`, whose rollback would drop the function.
- [A pair of steps of `recreateFunction`](decisions/migrations/recreate-function-pair.md): a step that drops and a step that creates share the owner and the privileges through a setting of the transaction, rather than one step that takes the steps between, options of `dropFunction` and `createFunction`, state of the process, or a temporary table.
- [The temporary schema last in the search path of migrations](decisions/migrations/temporary-schema-last.md): a temporary table of the session does not take the place of a table of the target schema, at the cost of `pg_temp` as the schema that a statement with no other schema creates in.
- [A partitioned table indexed by a step of its own](decisions/migrations/concurrent-index-of-partitioned-table.md): `concurrently` leaves PostgreSQL to reject a partitioned table, rather than indexing each partition or building without `CONCURRENTLY`.
- [Every key of the state in the table of versions](decisions/migrations/every-key-of-the-state.md): rather than one row of the last applied key, which would hide a migration merged before it and a state of another history.
- [Marking a step that cannot be undone](decisions/migrations/irreversible-steps.md): `irreversible: true` in place of `down`, and `down: null` for a step with nothing to undo, rather than a missing `down`, a value of `down`, such as a string or `false`, or a rollback that skips the step or its migration.
- [A baseline without a key or a row](decisions/migrations/baseline-without-a-key.md): the options of the history give it with the keys that it replaces, rather than a migration with a key and a row, one recorded key, a table of baselines, `replaces` in its module, or a check that the schema is empty.
- [Rolling back a baseline](decisions/migrations/rollback-of-a-baseline.md): a call that undoes every migration runs its `down`, rather than a baseline that is never undone or the own `down` of the first replaced migration.
- [An error of a baseline without a key](decisions/migrations/error-of-a-baseline.md): `key` of its `MigrationError` is `undefined`, rather than the last replaced key.
- [Each replaced key on a line of the command line](decisions/migrations/replaced-keys-on-the-command-line.md): rather than one line for the baseline.
- [Adopting a schema in the first migration](decisions/migrations/adopting-in-the-first-migration.md): the migration checks an existing schema against its own steps in a temporary schema by default, rather than a call that records it as applied or a saved description of the structure.
- [Accepting differences of structures by a function](decisions/migrations/accepting-differences-by-a-function.md): rather than a list of ignored tables, a list of known differences, attributes such as whether a column is nullable, or built-in leniency.

## Testing

- [Tests on the sources](decisions/testing/tests-on-sources.md): the tests resolve the package names to the sources, and separate package tests check the packed packages as consumers install them, rather than every test on the built packages.
- [Plans of a prepared statement in `explainStatement`](decisions/testing/plans-of-prepared-statements.md): a statement prepared under a forced plan cache mode and executed with its parameters as literals, rather than `EXPLAIN (GENERIC_PLAN)`, which rejects `ANALYZE`, or parameters bound to `EXECUTE`, which PostgreSQL rejects.
- [Explaining a statement in a transaction of a `Database`](decisions/testing/explaining-in-a-transaction-of-a-database.md): a nested transaction inside the transaction of the caller, rather than `BEGIN` and `ROLLBACK` on a connection, which would take any executor of one session.
- [Tests that commit in copies of the database](decisions/testing/temporary-databases.md): the test helpers create a copy for each test and pass the operations of the database to it, rather than leave the application to create, connect to, and drop each database.
- [Requests to an in-process server in the async context of their sender](decisions/testing/in-process-server.md): a recipe that captures the context for each request, rather than a helper that finds the current test of the process, or helpers that pass the ID of a test.
- [Stopping a temporary PostgreSQL server](decisions/testing/stopping-a-temporary-postgres.md): a process that waits for the end of a pipe of the test process, rather than a hook of the test runner, an exit handler, or a watcher that polls the process.

## Packages

- [The database layer as the package `kern-db`](decisions/packages/database-package.md): a package of one repository with the drivers as its subpaths, a public entry point for query builders on top of it, a regular dependency of `kern-orm`, a peer dependency of the migrator, and ranges of the major line.
- [Internal entry points for the types of declarations](decisions/packages/internal-entry-points.md): `kern-db/internal` and `kern-orm/internal` for the types that only emitted declarations name, rather than every type at the root or `@internal` tags.
- [Errors of another copy recognized by `instanceof`](decisions/packages/error-recognition.md): every exported error class recognizes the errors of another copy of its package by a brand of fehler, rather than by predicates, code of our own, or not at all.
- [Extensions of the ORM as packages of the scope `@kern-orm`](decisions/packages/extension-packages.md): with a peer dependency of `kern-orm` and only its public API, rather than subpaths of `kern-orm`, whose version and types always match it, or unscoped packages.

## Reorder

- [A target group within the query of `reorder`](decisions/reorder/target-group.md): the same column values select the list and assign a record to it, rather than a separate `set` that could also update unrelated columns.
- [Options of `reorder` as one object](decisions/reorder/options-as-one-object.md): `{ id, column, index }`, rather than the ID as an argument and the index under the key of the sort column, which is shorter but reads as a value of the column.
- [The type of `id` of `reorder` as the input of the key](decisions/reorder/type-of-id.md): rather than a type parameter checked against SQL fragments and queries, which a key of `jsonb` would otherwise take.
- [`NeighborNotFoundError` of a missing record of `after` or `before`](decisions/reorder/neighbor-not-found-error.md): a class of its own, which tells a missing neighbor from a missing record of `id`, rather than `NotFoundError` of both, which one `instanceof` check handles.
