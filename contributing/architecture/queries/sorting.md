# Sorting and pagination

- `orderBy` adds sort keys after those of earlier calls, and applies to a query of any rows: sorting a query of one row is the same as sorting it before `take`.
  - Column keys, objects with directions, and callbacks can appear in any order, and each callback contributes its keys at its position.
    The last [overload for mixed arguments](../../decisions/queries/mixed-sort-keys.md) gives callbacks the columns and relations even when the query type does not specify a result mode.
  - A string names a column or a selected field, sorted in ascending order, and an object gives them with their directions in the order of its keys, which JavaScript gives to integer-like keys first.
    A key names the column or the [computed column](selection.md#computed-columns) of the table under it, or else the field selected when `orderBy` is called ([decision](../../decisions/queries/names-of-sort-keys.md)); a query over the rows of queries rejects the key of a column in whose place it has [selected another field](sources.md#columns).
    A key of a query of values or after `map` names only a column, in types and at runtime.
    Types take the keys of the fields that every record has, without optional fields and index signatures.
    For a union of queries of tables without a common column, they take any key, which the runtime checks ([backlog](../../../backlog/union-of-queries-of-several-tables.md)).
    In a function that adds a field to a selection of a generic query, only a callback can sort by the field ([backlog](../../../backlog/sort-keys-of-fields-that-generic-functions-select.md)).
  - A direction is `asc` or `desc`, optionally followed by `nulls first` or `nulls last`, in lower case.
    The keys and directions of an object are checked at runtime too, since TypeScript accepts a computed key of type `string` as any column.
  - The callback receives the columns and the relations of the table, as the other callbacks of a query do ([nested queries and relations](selection.md#nested-queries-and-relations)).
  - The callback returns a sort key or an array of them: an expression or a query of one value, sorted in ascending order, or an `Ordering` made by `asc`, `desc`, or `orderBy` of one, which its class tells apart from them.
    An expression without a type sorts too, since sort keys are never decoded.
    A query is the sort key that it is as an operand of an expression ([queries in expressions](filters.md#queries-in-expressions)): a scalar subquery of its value, or `EXISTS` of its rows, and `asc`, `desc`, `orderBy`, and the callback reject the queries that an expression rejects.
  - The second parameter of the callback holds the expressions of the fields selected when `orderBy` is called, each with the key of its field (`toFieldExpression` of `expression/expression.ts`).
    A whole sort key of such an expression names the field in a `selectedField` node, and lowering sorts by the projection of the field, also when other fields have the same expression.
    A part of an expression, a condition, or a selected value takes the expression alone, since its kind and identity decide, for example, whether a mutation changes all rows.
    A key of `groupBy` and of `distinctOn` names its field in the same way.
    A key of a selected column of a joined source names the field too, although all its fields have one value, since [`after`, `before`](#rows-after-the-values-of-sort-keys), and the [text of sort columns](#text-of-sort-columns) take its value under the key of the field.
    An aggregate and `exists` keep the fields that they replace, so the keys still name them, also when `orderBy` follows the aggregate.
    An aggregate whose argument is the expression of group keys reads the first field of the expression if it is a key, or else the first of these keys, except after `distinct`, whose statement selects every field.
    A column of the table of the query and a `param` with a type have one value under every key, so their expressions name no field.
    A later selection that replaces the field leaves the order on the old expression, which is the first field that still has it, if any, as for an expression held apart, such as in a variable.
    A field of an aggregate or of `exists` is an expression of its query whose node holds the field, by which lowering finds the projection of the field, so that the statement sorts by it and evaluates the query once: only lowering creates the scalar subquery of an aggregate and `EXISTS` of a query.
    Lowering identifies the selected field rather than its query: each projection of a query is a subquery of its own, which PostgreSQL evaluates apart, so a query selected under several keys has a value under each, such as of `random()`.
    A sort key of the query held apart, such as in a variable, is a subquery of its own too.
    A field of nested rows throws when it is read, also by its key: nested rows are JSON, which PostgreSQL cannot sort by, and types do not tell them from expressions; so does a field of an aggregate or of `exists` that [`map` or `transform` converts](results.md#converting-results), which holds nested rows too.
    A query of values gets the expression of its value from another overload.
- The standalone function `reverseOrderBy(query)`, also called as `query.use(reverseOrderBy)`, reverses the direction of each existing sort key and swaps explicit `NULLS FIRST` and `NULLS LAST`.
  When the key omits the placement, PostgreSQL reverses it with the direction.
  - The new sort keys keep the same expression nodes in the same sequence, so selected fields still sort by their projections and the checks of `distinct` and `distinctOn` see the same keys.
    `distinctOn`, `limit`, and `offset` choose rows in the reversed order, which can change the first row of each group or the rows of a page.
  - Without sort keys it returns the query itself.
    A later `orderBy` appends keys in their own directions.
  - The function returns the exact type of its argument, including a union of queries, since the state omits the order.
    It preserves the row guarantee of a required relation and needs no helper effect.
- `limit` and `offset` apply only to a query of many rows, in types and at runtime, since a query of one row must find a second row to reject it.
  A helper that paginates passes types when it is applied to a query of one row and fails at runtime, since its effect does not record pagination.
  Their counts are non-negative safe integers, sent as parameters; a later call replaces the earlier one.
- `requireOrderedRows` checks the input of a list helper and returns it unchanged.
  It requires many rows, an order and no limit, offset or row lock.
  Without groups it rejects a possible aggregate by the conservative check of `query/may-aggregate.ts`, as `withSortKeyText` does.
  Unlike the check of a select of [`none`](execution.md#queries-of-a-db), it takes a fragment of `identifier` or `unsafeSql`, and a SQL fragment of a nested query that interpolates no column of the query and no query, although its text may name such a column, since rejecting them would leave out lists whose fragments aggregate nothing.
  The caller must supply a deterministic order.

## Rows after the values of sort keys

- `after` and `before` keep the rows that come after, or before, the values of the sort keys of a query in its order, such as the records after the last record of a page (`query/keyset.ts`).
  They are filters apart from pagination: they keep the order, the limit, the offset, and the fields of the query, and read no cursor.
  - Each call builds a condition from the current sort keys and adds it to the `user` filter as `where` does.
    A later `orderBy` or `reverseOrderBy` leaves that condition unchanged.
  - Like `where`, they end the guarantee of the row of a required relation, with the same two overloads, apply to a query of any rows, binding, and value, also after [`map`](results.md#converting-results), and restrict the rows of an aggregate query and of `exists`.
  - The values are an object, `SortKeyValues`, of which each sort key reads its own property, as an object condition reads its keys, so that a column named as a member of `Object` is not read from the prototype.
    The other properties are ignored, so that a record of the query, also with other fields, and the columns of the row of a parent query are such objects.
    A value is one that the type of its column or field encodes, `null`, an expression, such as a column of the row of a parent query, or a query of one value.
  - Types do not track the order of a query, so every property of `SortKeyValues` is optional, and they check only the values that the object gives; the runtime rejects an object that lacks the value of a sort key, also one of `undefined`, naming the column or the field ([decision](../../decisions/queries/rows-after-the-values-of-sort-keys.md)).
    So they also check the values that the query does not sort by, and reject a record with a field whose type does not encode the values that it decodes to.
    For such a record, users pass only the sort values.
  - The value of a sort key comes from one of these properties (`findKeyFields`):
    - A column of the table of the query reads the key of the column, or, when the object lacks it, the key of a selected field of the column.
    - Another value, such as a [computed column](selection.md#computed-columns), a column of a [joined source](joins.md) or of `$through`, or an expression, reads the key of the selected field that the sort key names (`needsName` in `query/order.ts`), or else of a field of the same value (`isSameValue`).
      The runtime rejects one that no field has selected, also in a query of values, whose field has no key for users.
    - A field under the key of a column of the table is not read, since the object and its types give the value of the column there; the runtime rejects a sort key that only such a field has.
  - The runtime rejects a query without an order, a sort key of an aggregate, which `WHERE` cannot compare, and one of a query, such as of a relation, which the condition would repeat; a query over the [rows of the query](sources.md) sorts by either as a column ([backlog](../../../backlog/expressions-as-sort-keys-of-after-and-before.md)).
  - The condition repeats the expression of a selected field, since `WHERE` cannot refer to a projection, so a volatile expression has another value there than in the result.
  - The rows that tie with the values in every sort key are left out, so the sort keys must identify a row of the result, such as by ending with the primary key, for the rows after a record to be all the rows that follow it.
    The primary key does not identify a row of a query with joins that repeat a record, which needs the key of the joined table too, and kern-orm does not check it.
- `before` is `after` in the opposite order, of the opposite directions and places of `NULL`, so it keeps the rows before the values without changing the order of the query, in which the rows nearest to the values come last.
- `NULL` has the place that PostgreSQL gives it: after the other values in ascending order and before them in descending order, unless the sort key says `nulls first` or `nulls last`.
  - The value that the type of a nullable column passes as `NULL`, `null` unless the type converts it with `transformWithNull`, is the place of the rows of `NULL`, which tie with each other, as they do in `ORDER BY`.
  - A column of a table that is never `NULL` (`mayBeNull`) has no such place: the runtime rejects a value passed as `NULL` for it, and an expression that is `NULL` for it compares as unknown, so the condition keeps only the rows that the sort keys before it put after their values.
    A column of the [rows of a query](sources.md#columns) takes `NULL`, and so does an expression, which is compared as a nullable column.
    Types accept `null` for every selected field whose key is not that of a column of the table.
  - The condition tests the place of `NULL` by `IS NOT DISTINCT FROM NULL` and `IS DISTINCT FROM NULL`, since `IS NULL` and `IS NOT NULL` read the fields of a composite value, and a type defined without `composite: true` does not tell that it is composite.
    For any other value, PostgreSQL parses them into `IS NULL` and `IS NOT NULL`, so the indexes and the plans are the same.
  - Whether a value is `NULL` is known when the method is called for a value that the type of the column encodes and for a column that is not nullable, unless a left join fills its occurrence of the table with `NULL` without a match (`nullable` of `TableSourceNode`); for another expression only PostgreSQL knows, so the condition of a nullable column compares both, and its rows tie by `IS NOT DISTINCT FROM`.
- The rank of `NULL` of a column, or of another value that a sort key can have, is `isNull()`, `isNotNull()`, or the negation of either as a sort key right before the column, such as `orderBy(row => [row.score.isNull(), row.score, row.id])`, which sorts the rows of `NULL` apart, as the place of `NULL` of the column does, and lets an index of the rank and the column, such as `((score IS NULL), score, id)`, start the scan of a page at its values where the rows of `NULL` come after them ([decision](../../decisions/queries/rows-after-the-values-of-sort-keys.md#a-rank-of-null-chosen-by-the-order)).
  - The rank must distinguish `NULL` from every other value, which `isNull()` and `isNotNull()` of a composite column do not, unlike `matches` of `null` ([backlog](../../../backlog/null-ranks-of-composite-columns.md)).
  - The rank and the column read the value of the column.
    The rank of a known value follows from whether it is `NULL` and the test in the order.
    For a value whose `NULL` only PostgreSQL knows, the condition applies the same test to the value, including any negation.
    Within a rank the rows of `NULL` tie, so the column is compared only for a value that is not known to be `NULL`.
  - The rank is never `NULL`, so the condition compares it with the column and the sort keys after them as rows, `(score IS NULL, score, id) > (FALSE, $1, $2)`; where no rank comes after that of the value, the condition selects the rows of its rank instead, such as `score IS NULL AND id > $1`, which the index bounds by every column, while a comparison of the rank that leaves out the column bounds only the rank.
- The condition compares adjacent sort keys of one direction as rows, such as `(a, b) > ($1, $2)`, and joins the others as alternatives, `a > $1 OR (a = $1 AND ...)`; where alternatives follow the first sort keys, it adds their bound, `a >= $1 AND (a > $1 OR ...)`, so that an index of the sort keys starts its scan at the values ([decision](../../decisions/queries/rows-after-the-values-of-sort-keys.md)).
  - A nullable column without its rank whose rows of `NULL` come after the values is compared as alternatives, `a > $1 OR a IS NOT DISTINCT FROM NULL`, which an index bounds only by the sort keys before it, so the query must sort by the rank before the column for an index to bound it.
  - A rank of a column that is not nullable is the same for every row, so the condition compares the column alone.
  - The rank continues the comparison of rows of the sort keys of its direction before it, `(rank, score IS NOT NULL, score, id) > ($1, TRUE, $2, $3)`, rather than selecting the rows of its rank, which an index would bound only by the sort keys before it.
  - `NULL` of a rank that comes before the other rank, such as of `row.score.isNotNull()` in ascending order, is compared without the column, `(score IS NOT NULL, id) > (FALSE, $1)`, which an index bounds only by the rank, so PostgreSQL reads the rows of `NULL` before the values too; so does `NULL` of a rank that comes last after sort keys of its direction, within their values ([backlog](../../../backlog/index-bounds-of-nullable-sort-keys.md)).
  - A value is in the condition once for each comparison of its sort key, up to three times, and up to four times for a column after its rank, as a parameter of its own or as its expression, so a query given as a value is a subquery at each place, and a volatile expression has a value at each.
- The rows that `groupBy` and `distinct` read are filtered before them, which keeps the groups and the distinct rows after the values, since a sort key without aggregates has one value in each group and is one of the fields that `distinct` compares.
  `distinctOn` chooses the first row of each group among the rows that pass the filters, so a filter by the values would change the first rows rather than keep those after the values: `after` and `before` reject a query of `distinctOn`, and `distinctOn` rejects a query of them, which its node marks with `keyset` ([backlog](../../../backlog/first-rows-after-the-values-of-sort-keys.md)).

## Text of sort columns

- `withSortKeyText` in `query/derived/sort-key-text.ts` pairs each item of a query of many rows with the PostgreSQL text of its sort columns, by the keys that `after` reads their values under, with `null` for SQL NULL ([decision](../../decisions/queries/pages-of-a-list.md)).
  It returns a `TransformedQuery`, so it closes the selection and the order, preserves the binding and nests as `transform` does.
  It rejects `distinct`, `distinctOn`, groups and possible aggregates, since extra projections or filtering before grouping can change the rows.
- The columns have the keys of `getOwnKey` and `findKeyFields` in `query/keyset.ts`, shared with `after` and `before`, once per key even with a NULL rank or a repeated key: by column key for the table of the query, and by the key of the selected field for a joined source.
  An expression other than a column, also of a computed column, is rejected, since its type does not tell its PostgreSQL type.
  A column of the rows of a query must have a [known PostgreSQL type](sources.md#columns).
  A scalar field of the column without a read expression supplies its text by position.
  Any other column gets a separate projection of the column itself without a read expression, under a fresh key for SQL alone ([result decoding](../sql.md#result-decoding)).
- `toSortKeyValues` requires exactly those keys, each with a string or, for a column that may be `NULL` and any column of the rows of a query, `null`.
  It creates expressions of parameters without application encoding, cast to the declared cast type of each column.
  The keyset filter sees the parameter's nullness through the cast.
  The type and session settings must give a PostgreSQL output that its input function reads as the same value.
  Built-in types do under the settings that decoding requires, `DateStyle` `ISO`, `IntervalStyle` `postgres`, and a positive `extra_float_digits`, with any `TimeZone`, since the text of a `timestamptz` has its offset.
  Under others, the text can read as another value without an error, such as `03/04/2026` of `SQL, DMY` under `SQL, MDY`, or a `real` rounded by `extra_float_digits` of 0 ([backlog](../../../backlog/portable-pagination-cursors.md)).
  An optional symbol key in `SortKeyText` keeps the text record from matching the all-optional `SortKeyValues` of a declared table directly.
