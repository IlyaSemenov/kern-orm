# Aggregates

- An aggregate method makes a query of the value of an aggregate function over the rows of the query, as a value of rows `one`, whatever its rows and value, unless it is an aggregate query or a query of [`exists`](#exists): it replaces the projections with the projection of the aggregate and ends the guarantee of the row, since an aggregate query always returns one row.
  - `count` without an argument is `count(*)`; with a column or an expression, `count` and `countDistinct` count its values other than `NULL`, each distinct value once for `countDistinct`.
  - `min`, `max`, `sum`, `avg`, `every`, `some`, and `stringAgg` call `min`, `max`, `sum`, `avg`, `bool_and`, `bool_or`, and `string_agg`, whose value is `NULL` without values other than `NULL`, which the type of the aggregate decodes, to `null` unless it [decodes `NULL` to a value](../types.md#values-of-null).
  - The argument is a column key or a callback that returns an expression with a type or a query of one value, as of `get` and `pluck`.
    The callbacks of `count` and `countDistinct` can also return raw SQL.
    Types do not check that PostgreSQL has the aggregate for the type of the argument, such as `sum` of `text` or `max` of `uuid`, which PostgreSQL rejects when the statement runs.
- A count is a `bigint` of PostgreSQL decoded as a number, with the operators of `orderingOperators`; a count outside the safe integer range of numbers fails to decode with `ResultDecodeError`, and a fragment of `sql(t.bigint)` gives a `bigint`.
- The type of the argument decodes the value of the other aggregates, which PostgreSQL writes as it writes the values of the argument, also where its SQL type differs, such as the `bigint` sum of `integer` values, the `numeric` sum of `bigint` values, or the `text` maximum of `varchar` values; so a type derived with `transform` keeps its values, such as a `Date` of `max`.
  The types of `sum`, `avg`, and `stringAgg` widen the literals of the argument as [computed values](../types/expressions.md#computed-values).
  The [read expression](../types/database-layer.md) of the type of the argument reads the value in that SQL type too, so it must take it, as `-value` takes the `numeric` average of `integer` values.
  - The average of `smallint` and `integer` values has a `numeric` type of its own with the conversions and the operators of the type of the argument, so that an aggregate of averages, such as their sum, keeps the fractional part.
    A fractional average that the type of the argument cannot decode, such as with `BigInt`, fails with `ResultDecodeError`.
  - `avg` rejects a type of the cast type `bigint` when it is called, since PostgreSQL averages its values as a `numeric`, which can have a fractional part that a type of `bigint` values cannot represent; an expression of a type that can represent fractional values, such as `sql(t.doublePrecision)` of the column, averages them.
    Types do not tell it, as they do not tell an aggregate that PostgreSQL lacks for a type.
  - The sum of `smallint` and `integer` values is a `bigint`, whose text `sum` checks before the type of the argument decodes it: a sum outside the safe integer range of numbers fails to decode with `ResultDecodeError`, as a count does.
    Its type has the operators of their type.
    `sum` rejects such a type with a [read expression](../types/database-layer.md) when it is called: the type decodes the result of the expression rather than the text of the sum, which the check reads, so a sum that a number cannot hold would decode without an error; a `sql` fragment of the column with a type of the `bigint` sum sums its values.
    PostgreSQL sums the averages of `smallint` and `integer` values as a `numeric`.
    Unless their type has a read expression, the check of the range applies to that sum rounded to a JavaScript number.
- It aggregates the rows that the filters, the limit, and the offset of the query choose, so a limit or an offset gives the aggregate of the rows of the page, which the order of the query chooses, and the limit of `take` before it gives the aggregate of at most one row, as does the key of `find` or `findBy` unless a value depends on the row.
  A query of [`groupBy`](#groups) has one such row for each group, a query of [`distinct`](distinct.md) one for each distinct row of its fields, and a query of [`distinctOn`](distinct.md#first-row-of-each-group) its first rows.
  - The rows are those of the source of the query rather than of its select list, so a selected aggregate function or set-returning function, which changes the rows of the query, does not change the rows that it aggregates, also after `distinctOn`; after `distinct`, the fields that it compares choose the rows.
  - `count()` ignores the order, since the number of the rows of a page does not depend on it.
  - `stringAgg` joins the values in the order of the query; the other aggregates do not depend on the order of their rows.
- The methods that keep the rows apply to an aggregate query as they apply before it: `where`, `find`, and `findBy` restrict the aggregated rows, and `orderBy` changes the rows of a page and the order of `stringAgg`; `limit` and `offset` reject it as a query of one row, so they come before the aggregate.
  The callback of `orderBy` receives the aggregate as the value of the query, and sorting by it fails in PostgreSQL with a limit, an offset, or `stringAgg`, and has no effect otherwise.
- `get`, `pluck`, the aggregate methods, and `exists` reject an aggregate query, at runtime as well as in types, also after the methods that keep its value, such as `where` and `coalesce`: its rows `one` are the aggregated rows without a limit, so a value of a row would decode several rows as one, and another aggregate would aggregate those rows rather than the row of the aggregate.
  - The `aggregate` part of the state tells an aggregate query or a query of `exists` in types, and a state that may be of one, such as `QueryStateOf<T>`, rejects them too ([decision](../../decisions/aggregates/aggregate-part-of-state.md)).
  - At runtime, the methods and lowering recognize an aggregate query by the projection of its aggregate, which only the aggregate methods select and `coalesce` keeps, so the node has no part for it.

## Aggregate functions

- The [aggregate functions of expressions](../types/expressions.md#aggregate-functions) select several aggregates in one statement, whereas an aggregate method makes a query of its own value.
- A query that holds one is no aggregate query: `isAggregateQuery` recognizes only the projection of an aggregate method, so its node and state have no part for it, and it keeps its fields, rows, and clauses as any query does.
  - It is what SQL gives: PostgreSQL returns one row of the aggregates, so rows `many` give an array of that row, and `take` gives the record.
  - A limit and an offset apply to the row of the result rather than to the rows that it aggregates, so `.limit(10).select(() => ({ total: count() }))` counts every row, unlike `.limit(10).count()`, which reads the rows of the page from a derived source.
- Types and lowering do not check where an aggregate stands, so PostgreSQL's errors apply: it rejects an aggregate in `where` and in the values of `update`, beside a row lock, and beside a column.
- PostgreSQL assigns an aggregate to the query that holds it, unless its arguments and its filter refer only to the sources of enclosing queries, also through a query nested in them, and then to the innermost of those queries ([PostgreSQL](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES)); a column of a query nested in them, which is its own, does not count.
  It applies to a function as it is written: one of only a column of the parent row of a nested query, such as `sum(form.position)` in a query of its fields, aggregates the rows of the parent query, whereas an aggregate method reads such an argument from a derived source and aggregates the rows of its own query ([SQL generation](../sql.md)).

## Groups

- `groupBy` makes a query give one row of each group of its rows, as `GROUP BY`, whose fields read the [aggregate functions](#aggregate-functions), and `having` filters the groups, as `HAVING`.
  - `groupBy` adds keys after those of earlier calls: column keys, or a callback that returns a key or an array of them, each an expression or a query of one value, with the second parameter as in [`orderBy`](sorting.md), whose field of nested rows or fixed field throws when it is read.
    A string always names a column, never a selected field ([decision](../../decisions/aggregates/group-keys-name-columns.md)).
    A call without keys rejects at runtime, since an empty list built in code would leave the rows ungrouped.
    Each key must be an ordinary expression; grouping sets, including `()`, `ROLLUP`, and `CUBE`, are outside the contract, also when written in a SQL fragment.
  - `where` keeps filtering the rows, wherever it is in the chain.
  - `having` takes what `where` takes, and is stored as `having` of the node, apart from the filters, combined with `AND` across calls.
    It requires an earlier `groupBy` at runtime only; types accept its call without one.
    Like `where`, it ends the guarantee of a required relation, so it has the same two overloads.
  - The second parameter of its callback holds the references to the selected fields, as in [`orderBy`](sorting.md), with the operators and the values of the types of their fields, such as `having((submission, selected) => selected.submissions.gt(1))`, or the expression of the value of a query of `get` or `pluck` with the operators of `valueType`.
    After an aggregate method, `exists`, or `map`, whose fields are not those of the groups, it is `undefined`, so that a condition cannot read the aggregate of an aggregate method, which in `HAVING` would aggregate the rows of a group.
    A field of nested rows or a fixed field throws when it is read.
- `groupBy` derives a state whose `aggregate` part is `false & Grouped`, retaining its rows, binding, and other parts while narrowing directly selected aggregate values.
  A conditional call can assign back to the original variable, but a union of different states rejects the call, as other state-changing methods do.
  It is constrained to a state of `aggregate: false` whose `value` is not `"mapped"`, so it rejects a query made by an aggregate method, `exists`, or `map`, also at runtime.
- Types do not check the columns outside the keys, which PostgreSQL rejects with SQLSTATE `42803`, naming the column.
  Types cannot decide what is valid: a key can be an expression over a column that is itself no key, a primary key makes the other columns of its table valid, and fragments are opaque; a partial check needs a new part of the state on every query.
- A directly selected unfiltered `sum`, `min`, `max`, `avg`, `every`, `some`, or `stringAgg` has the nullability of its argument in a query of groups, since each returned group has a row ([decision](../../decisions/aggregates/aggregate-nullability-in-groups.md)).
  - `GroupValue` carries the value in a group; `fieldTypes` retains it for record selections and `valueType` for callbacks of `get` and `pluck`, so `groupBy` narrows earlier selections as well as later ones.
    A union or an optional replacement narrows only when every possible field type guarantees a non-null value.
  - A nullable argument, a filter that may be present, or an operator or function of the aggregate retains its standalone nullability.
    `coalesce` of a query clears the group value of its projection, whose nullability follows the fallback instead.
  - References to selected aggregates in `having` keep their standalone nullable value and their group mark, so reusing one in an ungrouped query cannot claim a non-null value.
  - A directly selected unfiltered aggregate other than a count must belong to its grouped query; lowering rejects an aggregate of only sources of enclosing queries, including through subqueries.
    Aggregates of constants belong to their own query, and an explicitly nullable SQL fragment retains the SQL semantics of an outer aggregate.
    The ownership check applies regardless of argument nullability, which runtime types do not fully describe.
- The methods that choose rows and read values apply to the groups, as `limit`, `offset`, `take`, `get`, `pluck`, `distinct`, `distinctOn`, `map`, `transform`, and `use` do, and so do `in`, a nested selection, and `$select`.
  - `exists` tells whether the query has a group.
  - A key that is a selected field stays that field for an aggregate method and `exists`, so they read the groups that the query gives, also when two fields have equal expressions of a volatile function, or a field holds a query ([SQL generation](../sql.md)).
  - An aggregate method aggregates the groups: `.groupBy("a").count()` is the number of the groups, as `SELECT count(*) FROM (SELECT FROM t GROUP BY a HAVING ...) AS subquery`, and `.groupBy("a").max(p => sum(p.b))` is the largest sum of a group.
  - A query of groups that selects nested queries reads its page after an offset, and its first groups of `distinctOn`, from a derived source where [SQL generation](../sql/nested-rows.md) tells, so that its nested queries run only for those groups.
- A [row lock](locks.md) rejects a query of `groupBy`, and `groupBy` rejects a query with a row lock; [`update` and `delete`](../mutations.md#rows-to-change) reject a query of `groupBy`, and `isTableQuery` is false for it.
- A sort key of a selected field is the position of its projection, such as `ORDER BY 2 DESC`; a sort key that is not selected is its expression, or a sort key projection of a derived source when the query is packed or reads its page from one ([SQL generation](../sql.md#statements)).
- A nested query correlated on a key column is valid, such as a query of a relation by a grouped column of its parent, and one correlated on another column fails in PostgreSQL.
  A nested query that holds a copy of a key of an expression, with the same parameters if any, is valid since PostgreSQL 19; earlier versions match an expression with the keys only in the query of groups itself.
  `execution/error-hint.ts` adds this limit of versions to the error `42803` of a statement whose query of groups by an expression has a nested query.
  The hint does not tell the cause: PostgreSQL 19 gives the same code for other mistakes, such as a column that is not grouped, and equal SQL text does not tell a copy of the key, such as `a + 1` in `a + 1 * 2`.
  A selected field of a query other than an aggregate or `exists`, such as of `get`, is the JSON of nested rows, which PostgreSQL has no equality of, so its reference throws, and such a query is a key as a scalar subquery of its value: returned from the callback, or selected through `expr`.
  A selected field of an aggregate or of `exists` without `map` or `transform` is a scalar, whose reference is a key as it is; with them, it is nested rows too.
- The compiler binds the parameter of a cast once in a statement ([SQL generation](../sql.md#statements)), so the copies of a key built from one `param(type, value)` compile to equal text, which PostgreSQL takes for the key in `HAVING` and `ORDER BY`.
  Another parameter, such as of a value interpolated into `sql`, of an operator, or of `param` of an expression, is a parameter of its own at each place.
  So is a `param` that the function of a [computed column](selection.md#computed-columns) creates, since each read calls the function: `having` must take such a key from its second parameter, which holds the expression of the selected field.
- Only the position of its projection refers to a key with such other parameters or with a query, since each other place has parameters and aliases of its own ([backlog](../../../backlog/queries-repeated-in-a-statement.md)).
  - A condition of `having` cannot read such a key, also through its field: `HAVING` cannot refer to a projection, so a field is a copy of its expression there.
    Lowering `having` through the projections of the fields, as the keys are, would change no SQL, since the compiler gives each occurrence of a source an alias of its own.
  - Moving the condition to `where` is valid only when it keeps the meaning of the whole predicate, and building the parameters of the key from `param` must change it at every place, also in grouping, not only in the condition; a key that holds a query has aliases of its own at each place anyway.
  - A condition on such a key beside an aggregate under `OR` cannot be written.
  - A sort key of such a key requires the query to select it, unless the query is packed or reads its page from a derived source, which selects the sort key: another executed query that a later selection replaces the field of has no projection of it.
- A key of a field that a later selection replaces, which holds a query, is lowered apart from its sort key, so their nodes differ and PostgreSQL rejects the query, with or without parameters.
- A helper that guarantees grouping carries it in its effect, narrows earlier aggregate selections, and rejects a query made by an aggregate, `exists`, or `map` in types.
  A query with a row lock rejects it at runtime, since types do not record the lock.
- The `fieldTypes` part of the state holds the type of the value of each selected field of a query of records, the values that it encodes and its operators, as `valueType` does for a query of values, which the references of `having` and the narrowing of `groupBy` read.
  `result` holds only the decoded values, which do not tell the operators ([decision](../../decisions/aggregates/field-types-part.md)).
  - `select`, `clearSelect`, and the effect of a [helper](helpers.md) keep it by the rules by which `select` merges the result: a numeric key as a string, a replaced field, an absent optional replacement, and each branch of a union.
    A field of a union of expressions is a union of references, each taking only its own values.
  - A fixed field and the rows of a nested query other than of one value have no type of a value, so their references have no operators; a query of one value, such as of `get`, has the type of its value, though reading its field throws.
  - `SelectedFieldTypes` defers the merge of each selection until the types are read: comparing states, such as with the constraint of a helper, relates its type arguments, while `having`, `groupBy` after a selection, or a structural comparison of them merges the types.
    Its parameter of the earlier types is declared covariant: TypeScript measures it as bivariant through the merge, which reduced a union of queries whose field is an expression in one and a fixed field in the other to the query of the expression.
- The second parameter of the callback of `having` makes a call cost more also when its callback reads no field, since TypeScript resolves the types of the parameters of both signatures to compare them ([decision](../../decisions/aggregates/having-callback-parameters.md)).

## Exists

- `exists` makes a query of whether the query has a row, as a `boolean` value of rows `one`, whatever its rows and value, unless it is an aggregate query or a query of `exists`: it replaces the projections with the projection of `exists` and ends the guarantee of the row, since the query always returns one row.
  - It checks the rows that the filters, the limit, and the offset of the query choose, the groups of a query of [`groupBy`](#groups) with its keys and `having`, the distinct rows of a query of [`distinct`](distinct.md), or the first rows of a query of [`distinctOn`](distinct.md#first-row-of-each-group), and ignores the selected fields other than those that `distinct` compares or a key of a group or of `distinctOn` reads, nested queries among them, and the order, which the number of the rows of a page does not depend on.
  - Executed, it is `SELECT EXISTS (SELECT FROM ... WHERE ... LIMIT ... OFFSET ...)`, whose subquery selects the fields of `distinct` or the keys of `distinctOn`, since PostgreSQL requires a select list with them, and the keys of groups that are selected expressions; selected as a field, `EXISTS (...)` in the select list rather than a packed row, unless [`map` or `transform` converts it](results.md#converting-results); and in a condition, `EXISTS (...)`.
  - The methods that keep the rows apply to it as they apply before it, as to an aggregate query: `where`, `find`, and `findBy` restrict the rows that it checks, and `coalesce` keeps it as it is, since `EXISTS` is never `NULL`.
  - In types, it is marked as an aggregate query, `aggregate: true`, so that `get`, `pluck`, the aggregate methods, and `exists` reject it, as does the callback of a helper.
  - At runtime, the methods and lowering recognize a query of `exists` by the projection of `exists`, which only `exists` selects and `coalesce` keeps, as they recognize an aggregate query.

## Replacing NULL

- `coalesce` replaces a `NULL` value of a query of values, such as of `get`, `pluck`, or an aggregate, with a fallback, keeping the rows mode, so a missing row stays missing.
  It takes a value that the type of the value encodes, without a cast, so that PostgreSQL types the parameter by the value, such as `bigint` for the sum of `integer` values, or an expression; the type of the value decodes the result either way.
  - Types take the values that the `valueType` part of the state tells, as [queries in expressions](filters.md#queries-in-expressions) describe: those that the type of the value encodes, so that the sum of a `numeric` column takes a number; a query of records has `never`.
    It has one signature of both, since overloads would not make a call cheaper ([benchmark](../../../benchmarks/types/queries.bench.ts)).
  - Types take an expression of the values of the value, since its type decodes them, and keep `null` when the expression can be `NULL`.
    They check the values of the expression rather than its SQL type, as for the operands of operators, so PostgreSQL rejects an expression of a type that it cannot coalesce with the value, such as `text` with `numeric`.
  - Types remove only `null` from the value, which stands for `NULL` among the values of a type, as [types](../types.md#types-of-the-orm) state: `undefined` returned by a decoder stays.
    Of a type of [`transformWithNull`](../types.md#values-of-null), they remove the value of `NULL` instead, and keep a `null` of its other values.
    `coalesce` preserves a JSON `null` value, which is not `NULL`, and the type of the value decodes it: to `null` for `json` and `jsonb`, which types keep in `unknown` of JSON values without a shape and which a shape of `of` leaves out, and to `jsonNull` for `jsonWithJsonNull` and `jsonbWithJsonNull`.
- An aggregate keeps its fallbacks apart from its call, which lowering builds, and lowering wraps the call in one `coalesce` with them in order; the projection of `get` and `pluck` wraps its expression.
