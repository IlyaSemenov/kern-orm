# Results

## Result modes

- The result mode of a query has two independent parts: its rows, which are `many` for an array, `one` for a row that must exist, `nullable` for a row that is `null` when missing, or `optional` for a row that is `undefined` when missing, and whether a row is the value of its only projection instead of a record.
  The same rows mode gives the same result to an executed query and to nested rows.
  `take`, `get`, and `pluck` keep `optional`, so `take().optional().get("a")` and `take().get("a").optional()` are the same query.
  - A query of a relation `many` starts with rows `many`, and of a relation `one` with rows `one` when the relation guarantees the row, and `nullable` otherwise.
    A required relation guarantees it, apart from one to a table with [soft delete](filters.md#default-scope-of-a-table), whose record may be deleted; `guaranteesRow` and the type `GuaranteesRow` of `query/rows.ts` hold the rule, also after `includeDeleted`, while `required` of the relation stays `true` for [the schema check](../schemas.md#schema-check).
    A query of a table starts with rows `many`, and of a [singleton table](filters.md#queries-of-a-singleton-table) with rows `optional`.
  - The state of the query of a relation that guarantees its row records the guarantee apart from the rows mode.
    The relation guarantees only the record it relates, not one that also passes a filter, so `where`, `find`, and `findBy` end the guarantee and turn rows `one` of a guaranteed query into `nullable`, or `optional` for a query of values; `optional`, `nullable`, and `required` end it as well.
    So `field.form.where(...)` resolves to `null` without a matching record, while `required` before or after the filter keeps rows `one`.
  - A filter keeps the rows mode of a query whose row is not guaranteed, such as a query of `take` or `find`, which still rejects without a row: the order of `take`, `find`, and `where` never changes how a missing row is handled.
  - `take` turns `many` into `one` and adds `LIMIT 1`, keeping the offset and a limit of zero, so that `limit(0).take()` finds no row; a query of one row stays as it is.
  - `optional`, `nullable`, and `required` turn a query of one row into `optional`, `nullable`, and `one`, and reject a query of many rows.
  - The value of a missing row is never `null`, which would read as a `NULL` value: the method `nullable` rejects a query of values, and `get` and `pluck` turn rows `nullable` into `optional`.
  - `pluck` replaces the projections with one and makes the rows values, keeping the rows of the query apart from rows `nullable`; `get` is `pluck` followed by `take`.
  - `select` and `clearSelect` reject a query of values, at runtime as well as in types; `get` and `pluck` replace its projection, unless it is an aggregate query or a query of [`exists`](aggregates.md#exists).
  - The rows do not imply a limit, since a relation `one` and a query of `find` must detect several matches: `take` limits the query to at most one row when it changes rows `many` to `one`.
    `find` and `findBy` do so only in a query of a [relation through a table](filters.md#finding-by-a-key), where several matches are the same record.
  - The result mode applies to an executed query and to packed nested rows; a query nested in a scalar subquery, `EXISTS`, a derived source, or SQL text keeps only its SQL.
  - The result type of a query state is the union of the results of every mode it allows, such as of a union of rows modes or of states; `$execute` infers the whole query, so a union of queries gives the union of their results.

## Converting results

- `map` and `transform` convert the result of a query of a table or of a [mutation](../mutations.md#results) in code after decoding, executed or nested, which changes the result in types but not the SQL.
  `map` calls its callback with each record or value ([decision](../../decisions/results/map-of-values.md)), and `transform` once with what the query resolves to, also `null` or `undefined` of a missing row.
  Conversions run in their order, and the earlier ones feed the later ones; every `map` runs before every `transform`, since `map` does not apply after `transform`.
  - `map` does not call its callback for a missing row, which it tells from the absence of the row rather than from the value, since a row may decode to `null` or `undefined`.
  - `map` calls its callback with what a `NULL` value decodes to, `null` unless its type [decodes `NULL` to a value](../types.md#values-of-null), such as of an aggregate without rows, since it is a value of its row rather than a missing row ([result modes](#result-modes)), and types tell the callback to handle it.
  - Like a callback of `Array.map`, the callback of `map` receives the row, its index, and the array of rows ([decision](../../decisions/results/arguments-of-map.md)).
    A query of one row gives the index 0 and an array of that row, so that `take` after a helper that maps the records does not change what its callback can read, and nested rows give the index and the array of their own rows.
    Each `map` converts every row before the next one starts, and the next one receives the array of what it returned.
    A `map` calls its callback as many times as the array has rows at its start: an element that the callback replaces in the array arrives replaced, one that it adds is ignored, and one that it removes before its turn arrives as `undefined`, where `Array.map` skips it.
  - A callback must return its result synchronously, since decoding is synchronous.
    Nothing would wait for a Promise in a field of nested rows, and `then` and `$execute` would need to type each result by what `await` makes of it, on every query.
    Types reject a result of which a member of the union has a method `then`, such as a Promise or a bound query, through `SynchronousResult`, which `any`, `unknown`, and a `then` that may be `undefined` pass.
    At runtime, a result with a callable `then` fails decoding, whichever the type tells, without calling its `then`, which would execute a bound query.
    Both checks are those of `kern-db` (`utils/synchronous.ts`), which the functions of `transformWithNull` of a type share ([types](../types.md#values-of-null)).
    The rejection of a Promise that it fails on stays handled, since it would otherwise end the process after the query has reported the failure.
  - A callback that throws fails decoding, as a decoder of a type does ([SQL generation](../sql.md#result-decoding)).
- They apply to a query of a table and to a [mutation](../mutations.md#results); a query of `$select` and a [query of SQL text](../sql-queries.md) lack them.
- `map` keeps a query of a table a `SelectQuery`, so that the methods that choose its rows apply after it, such as to define a query with a helper once and filter and count it where it runs: `where`, `find`, `findBy`, `orderBy`, `after`, `before`, `limit`, `offset`, `distinct`, `distinctOn`, `take`, `optional`, `nullable`, `required`, `all`, `use`, and those of a [row lock](locks.md).
  - The aggregate methods and `exists` apply after it and drop the conversion, so their SQL and result are those without `map`, since no row is left for its callback, which is not called.
    A query of an aggregate or of `exists` that it converts still rejects them.
  - The methods that read or change the fields reject it, in types and at runtime, since the fields are what its callback receives: `select`, `clearSelect`, `groupBy`, `coalesce`, and `expr`; so do `get` and `pluck`, which return a value of a field of the rows and would silently drop the callback.
  - In types, `map` sets the `value` part of the state to `"mapped"`, which the states of those methods do not take, with no part of its own ([decision](../../decisions/results/map-state.md)).
    The `valueType` part stays, which tells a query of records that it converts from a query of values for the [check of a helper](helpers.md).
  - The result of `map` is no value of a column, so `null` of its missing row does not read as `NULL`: a filter of a query of a required relation that it converts makes rows `one` `nullable`, also of a query of values, and `nullable` applies to such a query.
  - After `map`, the [last overload of `orderBy`](sorting.md) exposes only columns and relations to callbacks because the mapped result type does not identify the selected fields.
    At runtime, callbacks still receive the selected fields or value from before `map` as their second argument.
  - `insert`, `update`, and `delete` reject it at runtime only, as they reject a query with selected fields.
- `transform` returns a `TransformedQuery`, a class apart from `SelectQuery`, like `RecordQuery`, with the members that differ by binding, `toSQL`, the method `transform`, and [`comment`](execution.md#comments), which leaves the result as it is, so that no other method of a query applies after it, in types as well as at runtime, since each would change what its callback receives, as `take` changes the rows.
  - It has the type-only member `transformed`, which `SelectQuery` lacks, so that TypeScript rejects a query of a table as a query of `transform` by the missing member rather than by comparing their states ([decision](../../decisions/results/transformed-member.md)).
  - It keeps the table and the relations of its query in its state, so that `$execute` and `$compile` check them.
- An expression takes no query that `map` or `transform` converts, in types as well as at runtime, since SQL reads the value of the query without its conversion: types require `value: true` of the states of `ScalarQuery` and `ValuesQuery`, the methods of `operandNode` and `valuesQueryNode` reject the query, and `sql` rejects it.
- A selection holds a converted query as a field of its rows, whatever its query is: a field of an aggregate or of `exists` becomes packed rows, since only their result plan holds a conversion ([SQL generation](../sql/nested-rows.md)), and it is nested rows for the callback of `orderBy`.
