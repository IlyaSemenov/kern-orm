# Filters

- An object condition takes, under the name of a relation of the table in the context of the query, an object condition on the related table: `EXISTS` of the query of the relation with `where` of the object, so an empty object matches any related record, and the conditions of one object apply to the same record ([decision](../../decisions/expressions/relations-in-object-conditions.md)).
  - The value must be such an object: building the query rejects another one, such as `null`, a callback, an expression, a query, or a condition of `and`, `or`, or `not`.
  - A query of `from(table)` has no relations, so the name of a relation is an unknown column there.
  - `whereDefined`, `find`, `findBy`, and `matches` take only columns, and of these, `whereDefined` and `matches` also [computed ones](selection.md#computed-columns).
- Objects of column values in `and`/`or`/`not` stay unresolved `values` nodes until `where` or `having` resolves them against the source and the relations of its query; the compiler rejects an unresolved one.
- `matches` is a Boolean expression of an object of column values over the references it receives, so it needs no `where` and refers to their columns whichever query it is used in.
  - Each key takes the source and the key of the column reference of the same name, and `matchColumn` of `query/resolve-values.ts`, which `where` calls too, matches its value; a key without a column reference rejects at runtime, and so does a value that a condition rejects as not an object of column values, which would otherwise read as `TRUE`.
  - Types cannot infer the table from references with relations, so they read the columns from the type of the references, as the keys whose values are expressions.
  - They check the object by its own keys, so that a further call does not pay for a constraint of the values of every column ([decision](../../decisions/expressions/matches-checks-own-keys.md)).
  - The result is `boolean`, with `null` when a matched column or value can be `NULL`, or a custom `eq` returns it; matching `null` of a column without [conversions](../types.md#values-of-null), or a value that the conversions of the column pass as `NULL` when its `eq` is that of `equalityOperators` or it has none, is a test for `NULL`, which is never `NULL`.
- Query filters are kept as separate `relation`, `scope`, and `user` predicates combined with `AND` at compilation; `where` adds only to `user`, so a user `OR` never bypasses the relation filter.
- `none` is a filter of the query, as `where` is: it sets `user` to `FALSE`, which absorbs the conditions of `where` before and after it, and ends the guarantee of a row as `where` does.
  Its SQL, such as of `toSQL`, `$compile`, and a nested query, filters by `FALSE`, so an update and a delete of its rows have their restriction; [a `Db`](execution.md#queries-of-a-db) skips the statements of any filter that is `FALSE`, such as also of `in([])`, that are known to return no row.
- A condition rejects, also at runtime, a value that is not an object of column values, such as `false` or an array, and an object without keys that is not plain, such as a `Date` or an instance whose values are getters: without keys it would read as an empty object, which is `TRUE`, and `where(false)` would select every row.
  It also rejects an instance of `SqlFragment` or `SqlQuery` of `kern-db`, whose properties would read as columns.
  An instance of a class with fields stays an object of column values, as types take it, since `where` resolves its keys against the columns and the relations of its source, and an empty plain object, of any realm, stays `TRUE`.
- An object of column values rejects `undefined` at runtime when `where` is called, naming the column, unless the type of the column replaces `eq`, which receives it; types reject it only with `exactOptionalPropertyTypes` ([decision](../../decisions/expressions/undefined-in-object-conditions.md)).
- `whereDefined` is `where` of an object of column values without its columns of `undefined`, also of a column whose type replaces `eq`; it takes no other condition, and its types take `undefined` also with `exactOptionalPropertyTypes`.
  Without values, it is `where({})`: it filters out no row, so `update` and `delete` [still require a restriction](../mutations.md#rows-to-change), but it changes the state of the query as any filter does, so that types, which cannot tell whether a value is `undefined`, agree with the runtime.
- The callback of `where` types a literal that it returns by its column, such as of an enum, so `where` takes its filter as `QueryWhereFilter`, a conditional type of the state of the query, which TypeScript resolves before it types the body of the callback, once for every overload ([decision](../../decisions/expressions/where-filter-type.md)).
  - On a query that the overload that keeps its state rejects, such as of a required relation or of a helper, a literal requires an object or a callback with a parameter: the query resolves the type parameter of that overload to its constraint, which has no columns, and TypeScript types a callback without parameters by it, for every overload.
- `where`, `and`, `or`, and `not` take a query of a table of one Boolean value as a condition, such as `not(form.fields.exists())`, as an expression takes it as an operand ([queries in expressions](#queries-in-expressions)).
  Only types check that the value is Boolean: at runtime, as for an expression, PostgreSQL rejects a predicate of another type, such as in `WHERE` or `NOT`.

## Queries in expressions

- An expression takes a query of a table of one value, such as of `get`, of an aggregate, or of [`exists`](aggregates.md#exists), wherever it takes an operand: as a condition, an operand of an operator, such as `field.position.lt(form.fields.max("position"))`, a value of an object condition, an item of the list of `in`, the fallback of `coalesce`, an operand of a [function of expressions](../types/expressions.md#functions-of-expressions), a value of `param` with an expression, and a value of an [insert or an update](../mutations.md#values).
  A [sort key](sorting.md) takes it too, and so does the value that a callback of `get`, `pluck`, or an aggregate method returns ([nested queries and relations](selection.md#nested-queries-and-relations)).
  A query of `exists` is `EXISTS` of its rows, and another query a scalar subquery of its value.
  - The query keeps its `Db`, which must be the `Db` that runs the statement, as for a nested query of a selection.
  - At runtime, it rejects the queries of a shape that types reject: a query of records or of rows `many`, and a query of `$select`, a [query of `map` or `transform`](results.md#converting-results), a mutation, and a query of SQL text.
    The modules of expressions recognize a query by the method of the symbol key `operandNode` of `expression/expression.ts`, which every class of queries has, since the queries import those modules; the method of `SelectQuery` returns the node of the query in an expression, and the others reject the query.
    An expression has the method too, so that `toValueNode` recognizes either by one lookup of the symbol, which it writes out rather than calling `isOperandSource` ([decision](../../decisions/expressions/operand-recognition.md)).
  - Types check the value of the query, as they check the values of an expression operand, rather than its SQL type.
- Types type a query by its value in an expression, `ScalarValue` of `query/operand.ts`: the value of an aggregate query, such as `boolean` of `exists` and `boolean | null` of `some`, and of a query whose row a required relation guarantees, such as of `field.form`; the value or `null` of another query, such as of `get`, which is `NULL` without its row whatever its rows mode.
  A query has this value as a member for types only, from which `and`, `or`, `not`, and the operators infer it for each operand.
- `ScalarOperand` accepts an expression or a query of one value, as in counting, sorting, and grouping.
  `TypedOperand` requires the runtime type of the value for operations that decode it.
- Types take a query in an expression as `ScalarQuery`, an interface of the state, the value, and two methods of a query, `exists` and `[operandNode]`, rather than as a query, which would compare every method of the query.
  So they reject a copy of a query, whose type lacks its methods, but not a copy of a value of type `ScalarQuery`, whose type has `exists`; at runtime, such a copy is a value of a parameter, or an object of column values in a condition, whose keys `where` rejects as unknown columns.
- `Operand`, the operand of the built-in operators, includes `ScalarQuery`, and `OperandValue` reads the value of a query without inferring it from `ScalarQuery`, which would add instantiations to each call of an operator.
  An object condition reads the operand of the `eq` of `equalityOperators` from the type of its column, which costs less in types than inferring it from the method of the column ([decision](../../decisions/expressions/object-condition-operand.md)).
  For another `eq`, such as one of `withOperators`, it infers the operand from the method and requires a predicate as its result.
- `in` takes a query of values of a table of any rows, such as of `pluck`, beside a list, as `IN` of the statement of the query, which keeps its order, limit, offset, [`distinct`](distinct.md), and [`distinctOn`](distinct.md#first-row-of-each-group); the statement of a query of `exists` or of an aggregate has one row.
  - The query keeps its `Db`, as a query in an expression does.
  - At runtime, `in` rejects a query of records, and a value other than an array or a query of a table, such as an expression or a query of `$select`.
    It recognizes a query by the method of the symbol key `valuesQueryNode` of `expression/operators/equality.ts`, as an expression recognizes an operand by `operandNode`; only `SelectQuery` has the method, since `in` rejects every value other than an array and a query of a table, so the other classes need no method that rejects them.
  - Types take the query as `ValuesQuery` of `query/operand.ts`, an interface of the state and the method `exists`, as `ScalarQuery` is, and type its values by the result of its state, without `NULL` of a missing row, since `IN` of no rows is `FALSE`.
  - `in` has one signature of a union of a list and a query, so that the error of a wrong list describes the list without the cost of overloads in types ([decision](../../decisions/expressions/in-signature.md)).
- `sql` takes a query of a table of any rows and value, also of records or of rows `many`, as a subquery in SQL text, as [types](../types/sql-fragments.md) describe; a query of one value there is the operand that it is in an expression.
- `expr` of a query of one value gives an expression of the value with the operators of its type, such as `form.fields.count().expr().gt(3)`, so that the value stands on the left of an operator; the expression has a type, so `select` takes it.
  - It holds the node of the query in an expression: it keeps the `Db` of the query, is `NULL` without its row whatever the rows mode, and rejects the queries that an expression rejects, at runtime and in types.
    The type of the projection of the query, also of an [aggregate](aggregates.md), decodes its value and gives the operators.
  - A query is not an expression: it executes, keeps its `Db` and the relations it uses, and takes `where`, `orderBy`, and `coalesce` after an aggregate.
  - It takes the query from `this`, as the other methods do, and the operators are neither methods of the query nor functions of their own ([decision](../../decisions/expressions/expr-of-queries.md)).
- The `valueType` part of the state holds what the type of the value gives, its operators and the values that it encodes, which `get`, `pluck`, the aggregate methods, and `exists` set, and which `coalesce` reads too.
  - `SelectQueryState` types the part as `unknown`, and only the states of `expr` and `coalesce` narrow it, so that a query compared with another state, such as a nested query or an operand, does not instantiate the operators of its type.
  - The type of a column or an expression gives the part as an object of two members rather than as parameters of an alias of a state, which TypeScript instantiates with each new mapper; those of a count and of `exists` are interfaces, which it does not instantiate.
  - The mark of `TypedExpression` holds the operators, from which the state of an expression reads them.
  - These choices limit the cost of a query that does not call `expr` ([decision](../../decisions/expressions/value-type-part.md)).

## Finding by a key

- `find` and `findBy` are `where` of the values of a key that makes a query of many rows a query of rows `one`, in one derived query, so they apply to a query of any rows, binding, and value, such as of a relation or after `pluck`: the query of rows `one` rejects with `NotFoundError` without a row, and a query of one row keeps its rows mode, such as `optional`, after the filter ends the guarantee of its row.
  - In a query of a table or of a relation that compares its keys directly, without joins, the values of a key match at most one row, so they add no limit, unlike `take`, and keep the limit and the offset of the query; the query rejects several rows, such as where the database lacks the key or a value depends on the row, such as ``find(sql`id`)``, as a query of a relation `one` does.
    A query with [joins](joins.md), also of a relation through a table, takes one row by a limit, as `take` does, since several joined rows can repeat the record of a key; no mutation takes such a query.
    Without a limit, a [mutation](../mutations.md) tells a query of `find` and `findBy` from one of `take`, whose rows it cannot limit.
  - `find` takes the values of the primary key in the order of its columns, as `keys.primaryKey` of the table lists them; `findBy` takes an object of the columns of exactly one key, primary or unique, in any order.
  - A value is what `where` takes for its column, such as a column of the parent row of a nested query, but never `undefined` or a value passed as `NULL`, even where the `eq` operator of the column takes it: the columns of a unique key may be nullable, and `IS NULL` matches several records.
    `null` is such a value, unless the [conversions](../types.md#values-of-null) of the column pass it as another value.
  - `findBy` reads the keys and values of its object when it is called, into an object of column values of its own.
- Types read the keys from `TableKeys`, as `IsKey` does.
  - `find` takes values of type `never` on a table whose type tells no primary key, such as a table without one or a table typed as `Table<Name, Columns>`.
  - `findBy` infers the columns of its object and checks them with `IsKey`, with an error at the call; a union of objects of the keys would accept the columns of two keys together.
    It takes only the keys that the type of the table tells, and any columns on a table of `any`, such as of `AnySelectQuery`.
- At runtime, `find` rejects a table without a primary key and a number of values other than the number of its columns, `findBy` rejects columns that `isKey` does not take for a key, and both reject `undefined` and a value passed as `NULL`.
- A query of `find` or `findBy` keeps the key for [`upsert`](../mutations.md#upserts), as a [query of a singleton table](#queries-of-a-singleton-table) keeps the key without columns:
  - In types, its state is `FoundState`, which has the part `foundKey` of the columns of the key outside of `SelectQueryState`, so that every change of the state by `ChangeState` drops it; the methods that keep the state, such as `where`, `orderBy`, and the row locks, keep the part too, and `use` gives the state of the query that its callback returns.
  - The part is the columns themselves, so that `upsert` takes the values by the key of the query.
    A member of an object of the columns beside them keeps a query of one key from standing for a query of another, even of a key of more columns, such as a query of `id` for one of `tenantId` and `id`; it does so also where TypeScript compares the members of a state and without `strictFunctionTypes`.
    So a union of queries of `find` and `findBy` by different keys is a union of different states, which rejects the methods that change the state, such as `select` and `get` ([decision](../../decisions/queries/state-changing-methods-on-unions.md), [backlog](../../../backlog/unions-of-queries-of-find-and-findby-by-different-keys.md)).
  - `FoundState` is an interface of every part of the state rather than `ChangeState` with the part, so that `find` and `findBy` cost fewer instantiations ([decision](../../decisions/mutations/upsert-types.md)).
  - At runtime, its node keeps the values of the key as `foundKey` only after a query of a table without clauses; `derive` drops them unless its caller passes them, as [`comment`](execution.md#comments), which labels the statement without changing the query, and [`includeDeleted`](#default-scope-of-a-table) do, whereas a method or a function that returns the query itself, such as `use` of a callback that does, keeps them.

## Default scope of a table

- A table with [soft delete](../schemas.md) has a default scope, a condition of its records that queries take by default: that its column is `NULL`.
  `query/table-scope.ts` creates it, adds it to the filters of a query, and removes it, so that the code that calls it does not depend on what the condition is.
- `createQueryNode` sets it as the `scope` filter of every query of the table, of a relation to it, nested or not, so each occurrence of the table has its own, also in object conditions on relations.
  - A joined table, also the one that a relation goes through, has its default scope in `ON` of its join rather than in `scope`, which is of the table of the query, so that `includeDeleted` of the query changes only its own table.
  - A table interpolated into `sql` stays its name, without the condition, and `isTableQuery` ignores `scope`, so that `insert`, `upsert`, and `aliasOf` take the query of the table.
- `includeDeleted` and `onlyDeleted` (`query/derived/deleted-records.ts`) are standalone functions for `use` ([decision](../../decisions/mutations/soft-delete.md)).
  - `includeDeleted` removes `scope` and keeps the key of `find`, so that `upsert` applies after it.
  - `onlyDeleted` removes `scope` and adds a condition to `user`, which a later `includeDeleted` keeps and which counts as a restriction of `update` and `delete`.
    Its type `OnlyDeleted` changes the state as `where` does, also that of the query of a helper, so that types reject the helper on a mutation.
    Unlike `where`, it drops `foundKey` of a query of `find` or `findBy`, so that types reject `upsert` after it; in the reverse order, such as `use(onlyDeleted).find(id)`, types allow `upsert`, which rejects at runtime.
  - They reject a query of a table without soft delete at runtime, and in types by `SoftDeleteQuery`, also of a table that may be without it, such as `AnyTable`: an ignored `onlyDeleted` before `delete({ hard: true })` would delete a record that is not deleted.

### Scoped keys

A scoped key is a [key that holds only among the records that are not deleted](../schemas.md), so it identifies one record only in a query with the default scope.

- A query of `findBy` by such a key, also of a filtered query, and a query of a relation `one` that depends on it have the key as `scopedKey` of their node.
  `derive` keeps `scopedKey` even when it drops `foundKey`, such as after `where` or `optional`.
- `includeDeleted` and `onlyDeleted` reject a query with `scopedKey`, and `findBy` rejects such a key on a query without the scope (`query/scoped-key.ts`).
  They reject it before a statement runs: the number of the rows is checked after it, so that `delete({ hard: true })` by the key would delete several deleted records before it rejects.
- Types accept these calls, since the state of a query does not tell that `includeDeleted` has removed the scope.
- Joins and nested conditions need no check: no other function removes the scope of a query, a joined table has its own in `ON`, and a query over the rows of another has no keys.

## Queries of a singleton table

- A query of a [singleton table](../schemas.md) starts as a query of its row in rows `optional`, as of `find` of a key without columns: a schema, a `Db`, and `from` start it so, whereas a query of a relation to the table starts in the rows mode of the relation.
  - It adds no limit, as a query of `find` adds none, so it rejects a second row, such as of a table without its unique index, and a [mutation](../mutations.md#rows-to-change) tells it from a query of `take`.
  - It takes the methods of a query of one row: `optional`, `nullable`, `required`, `get`, `find`, `findBy`, the aggregate methods, and `exists` apply to it, `take` keeps it as it is, and `all`, `limit`, `offset`, `distinct`, and `distinctOn` reject it, in types and at runtime.
- In types, its state is `SingletonQueryState`, `InitialQueryState` of rows `optional` with the part `FoundKey<never>`, so that [`upsert`](../mutations.md#upserts) applies to it as to a query of `find`, and the methods that change the state drop the part, as they drop it after `find`.
  - The entries of a schema and a `Db` type a query by `TableQueryState` of its table: `InitialQueryState`, `SingletonQueryState`, or their union where the type of the table does not tell whether it is a singleton.
    It is distributive over the `singleton` of the type of the table, so that a table of a generic type gives the state of the constraint of its `singleton`; but TypeScript defers it for such a table, as for the tables of a schema of a type parameter, so that the table of the state is not the type of the table, and `insert` rejects values of `InsertValues` of that type.
  - `from` types its query by overloads of those states rather than by `TableQueryState`, so that a query of a table of a generic type, such as `from(table)` of `T extends typeof form`, has a state of `T` itself.
  - `TableQueryState` is a conditional type of the table, which costs the first use of an entry and the first comparison of two `Db` types more instantiations than `InitialQueryState` alone, whereas the methods of a query cost the same ([decision](../../decisions/schemas/singleton-tables.md)).
- At runtime, its node keeps the values of the key without columns, an empty object, as `foundKey`.
  `isTableQuery` takes it for a query of a table without clauses by the rows mode that its table starts with, so that `insert`, `find` and `findBy`, which keep their key, and `sql`, which interpolates the name of the table, take it as such.
