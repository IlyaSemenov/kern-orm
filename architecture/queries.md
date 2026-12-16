# Queries

- **Query** (`query/`): immutable query object wrapping a semantic query node (`query/node.ts`), whose fields are expressions, the rows of nested queries, or fixed fields.
  Its type carries one state object of its table, the schema context of its relations, the record or value of its rows and the type of its value, its result mode, and the relations whose records it and its nested queries select; a method replaces only its own parts, so new state is a new part rather than a new type parameter.
  The schema context is the relations of the schema the query starts from, by table key, and the key of its table there, so the same table queried from schemas of different relations gives different types.
  A query of `from(table)`, and of a table without relations in its schema, has the context without relations, and a query whose table has relations is also a query of the same table without them in types.
  At runtime, a query holds the context of its table in the schema or `Db` it starts from, which each of them creates once for each of its tables, whose relations the references of `select` start; a query of `from(table)` holds the context without relations.
  A query is covariant in its state and its kind, as `out` declares on `SelectQuery` and TypeScript checks: its methods take the query they are called on from `this`, and of them only `toSQL` reads the kind of the class, so that comparing two queries of different states, such as the entries of two `Db` types or a query passed to `$execute`, compares their states rather than their methods ([decision](../decisions/queries/query-methods-typed-by-this.md)).
  - The methods that keep the state in types, `orderBy`, `limit`, `offset`, `distinct`, `distinctOn`, `where`, `having`, `after`, and `before` of a query whose row is not guaranteed, and `use`, which returns the query of its callback, take the whole query, so that they also apply to a union of queries; `where`, `having`, `after`, and `before` of a guaranteed query change its state.
  - A method that changes the state takes the state and the kind of the query, which TypeScript cannot infer from a union of queries of different states, so such a union rejects it ([decision](../decisions/queries/state-changing-methods-on-unions.md)).
  - A parameter that takes queries of other states, such as of `$execute`, `$compile`, and `defineHelper`, and a nested query of a selection are typed by `SelectQuery` of either kind, those of `$execute` and `$compile` also by the `RecordQuery` of `$select`, and those of `$execute` and `$compile` and a nested query also by a [query of `transform`](#converting-results); a copy of a query made by spread or rest lacks its methods, so it is not a query.
- The classes of queries, `SelectQuery`, `TransformedQuery`, `RecordQuery`, and `MutationQuery`, share no base class, so each declares `types`, `db`, `then`, `catch`, `recover`, `finally`, `toSQL`, and [`comment`](#comments); only these declarations repeat, since `executeOnAwait`, `getQueryCatch`, `getQueryRecover`, `getQueryFinally`, and `compileToSQL` of `query/kind.ts` and `createComment` of `sql/comment.ts` of `kern-db` hold the logic ([decision](../decisions/queries/query-classes-without-base-class.md)).

Queries come in two kinds that share the query methods and differ only by execution context:

- An unbound query starts from a schema, needs no database connection, and can be defined at module level.
  A `Db` can execute it with `$execute` if its schema contains the tables and the selected relations of the query and every bound nested query belongs to that `Db`.
- A bound query starts from a `Db` and executes there when awaited or nested in a query that the same `Db` runs; its methods return queries bound to the same `Db`.

## Query objects

- Common operations such as adding sort keys are query methods.
  `query/derived/` holds standalone functions that derive a query from another, such as [`reverseOrderBy`](#sorting-and-pagination), and compose through [`use`](#helpers) ([decision](../decisions/queries/methods-and-functions.md)).
  They can call `derive` in `query/select.ts` just as the methods of `SelectQuery` do, without a dependency of the class on these functions.
  They check for a `SelectQuery` of the same copy of the ORM with `checkSelectQuery`, since a helper can also receive a mutation.
- Reusable query nodes hold no connection, transaction, or per-execution state.
- Nodes, queries, and their nested objects, such as query filters and column attributes, are frozen.
  Arrays of nodes, such as operands and projections, are immutable only by their `readonly` types, since freezing an array makes iterating it many times slower on every query built and compiled ([decision](../decisions/queries/unfrozen-node-arrays.md)).
  Parameter nodes hold their values by reference and encode them on every compilation.
  `where` reads the keys and values of an object of column values when it is called; a condition built in advance holds its objects by reference until then.
  A `Db` copies its bind options when it is bound.
- Only a bound query has a callable `then`, at runtime as well as in types, so returning an unbound query from an async function never executes it.
  A query of either kind may execute, so awaiting it or returning it from an async function is a type error.
  Its `then` may be `undefined`, so `Promise.resolve`, `Promise.all`, and a `then` callback that returns it type their result as the query itself even when it executes; `$execute` executes it.
- `catch` and `finally` of a bound query execute it as its `then` does, once for each call, and settle as those of a Promise of its result.
  They are typed by the kind, as `then` is: those of an unbound query are `undefined`, at runtime as well as in types, and TypeScript rejects a call of those of a query of either kind ([decision](../decisions/queries/catch-and-finally-typed-by-kind.md)).
  They are accessors of the classes, while the constructor assigns `then`, so that deriving a query does not assign them.
  TypeScript allows calls of them on a union of bound queries of different states or classes, as on a union of Promises.
  A bound query has no `Symbol.toStringTag`, so it fits `PromiseLike` and not `Promise`, which has started and settles once ([decision](../decisions/queries/queries-not-promises.md)).
- One class serves both kinds of queries: the members that differ by kind, `then`, `catch`, `recover`, `finally`, `db`, and the options of `toSQL`, are typed by the kind parameter rather than declared by a subclass, so a query of either kind is one type whose overloaded methods TypeScript can call, and a function generic over the kind keeps it.
  `then`, `catch`, `recover`, and `finally` of a bound query are the interfaces `BoundQueryThen`, `BoundQueryCatch`, `BoundQueryRecover`, and `BoundQueryFinally`, which the root of `kern-orm` exports for the declarations of consumers that name them ([decision](../decisions/queries/bound-members-as-interfaces.md)).
  Methods take the kind from the query they are called on, so they apply to a union of a bound and an unbound query of one state, such as of a conditional expression, and a method that changes the state gives a query of either kind.

## Statement recovery

`recover(predicate, handler)` of a bound query executes it once, as awaiting it does, and resolves to the result of `handler` when its statement fails with a `QueryError` that `predicate` accepts ([decision](../decisions/queries/statement-recovery.md)).

- It compiles the query, resolves the database, and rejects a row lock outside a transaction once, in the context of the caller, as `$execute` does, also for a query of `none`, which runs no statement.
- In a transaction block, also of a test transaction alone, the statement runs alone in a nested level, so that the enclosing transaction continues after its error, by the rules of nested levels: in a transaction, the level rejects other statements of the enclosing one while it runs, so the caller must await `recover` before starting another query of the transaction; in a test transaction alone, they wait for their turns.
  A test transaction alone needs the nested level too, since its level would otherwise wrap the statement in a savepoint whose errors `recover` could not tell from those of the statement.
  Outside a transaction block, the statement runs directly.
- `predicate` gets only the error of the statement, after the nested level ends, and `handler` runs in the enclosing transaction.
  An error that `predicate` does not accept rejects as it is, with the enclosing transaction still usable.
  A serialization failure, `40001`, and a deadlock, `40P01`, reject without `predicate`, so that the caller runs the transaction again; so do a `ConnectionError` and an error of the savepoint.
- Decoding of the result runs after the nested level, so that its error, such as of `transform`, keeps the changes of the statement, as when the query is awaited.
- The `Db` holds the implementation under the symbol `recoverKey`, so that a bundle that only compiles queries leaves out the classes of the errors that it checks.
- `BoundQueryRecover` has one call signature, which TypeScript can call on a union of bound queries, and takes the type of the error of `handler` from the type predicate of `predicate`; `isUniqueViolation` declares its overload without a name last for it, as [drivers.md](drivers.md#errors) states.

## Selection

- A query returns only explicitly selected fields: without `select` its records have no fields, and `select("*")` selects all columns of the table.
  A fixed argument that names a single column guarantees its field.
  Keys chosen from a union, an index signature, or an array of unknown length are optional in the result and in references to selected fields unless another selection or argument guarantees them ([decision](../decisions/queries/dynamic-column-keys.md)).
  A key must be typed as string literals, `string`, or a template: a key typed as a member of a string enum is not told as the column of its value, so that it loses or mistypes the field beside a key or a selected field of that value ([decision](../decisions/queries/string-literal-column-keys.md)).
  A record is a plain object, so reading an optional field whose key names a member of `Object.prototype`, such as `toString`, gives the inherited member when the query does not select it, which its type does not include ([open question](#open-questions)).
- A selected field other than a fixed field is a projection: an expression, the key of the field, and the type of the expression, which decodes its values; the projections are the result fields of the compiled query.
  A projection of nested rows has the result plan of their query instead of a type.
  An expression without a type, such as a raw fragment of `sql`, cannot be selected, since a TypeScript type does not determine how to decode its values; it is rejected at runtime by its missing type and in types by the mark of `TypedExpression`, which selection requires, `Expression` includes, and `AnyExpression`, such as an operand of a generic operator, lacks.
- Each `select` appends fields under new keys and replaces fields under existing keys without moving them; the same expression can be selected under several keys.
  The last selection of a key determines the whole field, such as its expression and its decoding type, so each key has one field and repeating a column is idempotent, within a call as well as across calls.
  Result types merge fields by replacing overlapping keys, independently for each branch of a union of records or selections; a result of `any` stays `any`.
  Numeric keys are normalized to strings before merging, matching JavaScript object keys.
  A lookup through an index signature includes the values of overlapping fields from either selection and `undefined` for a missing field, including in references to projections.
  An optional selection retains the input field's requiredness and allows either its previous value or the selected property value, including `undefined`.
  `clearSelect` removes all fields and keeps the other clauses.
  Outside helper callbacks, TypeScript can reduce a union to a query of fewer fields when the shared fields have compatible types and the other state parts match; selecting a key hidden by that reduction replaces its runtime field.
- A callback of `select` comes last, alone or after column keys or `"*"`, and such a call selects the same fields as a call of the keys followed by one of the callback, in types and at runtime ([decision](../decisions/queries/keys-before-a-callback-of-select.md)).
  Types take one list of keys and one callback, so a list of keys that may be one of several, such as `[] | ["id"]`, must be in a call of its own before that of the callback.
  A callback before another argument rejects at runtime too, and `"*"` after the first argument is the key of a column, so that a list of keys chosen at runtime does not select all columns after other keys.
- The key of a field names only the field of a record: the column keys passed to `orderBy` and `groupBy` and column references resolve against the columns of their source, and the keys of an object condition also against its relations, never against selected keys, which only the second parameter of a callback gives.
- A fixed field (`query/fixed.ts`), which `fixed` creates, is a field whose value comes from code and never reaches PostgreSQL, unlike `param` ([decision](../decisions/queries/name-of-fixed.md)): it has no projection, and its value is in the result plan ([SQL generation](sql.md#result-decoding)).
  - It is not an expression: types take it only in a selection, and at runtime it rejects as an operand, also as the value of a column of an unknown type, and `get`, `pluck`, and the aggregate methods reject it as their value.
  - Types keep the literal type of a primitive, such as `"none"`, so that a branch beside a column gives a union of its values, and leave objects and arrays mutable.
  - A selection holds it in place among its fields, so a later selection replaces it by key as any other field; reading it among the references of the callback of `orderBy` throws, as reading nested rows does, rather than dropping a sort key silently, and a query that selects a field conditionally must sort by it under the same condition.
  - Its record holds the value by reference, the same in every row.

## Result modes

- The result mode of a query has two independent parts: its rows, which are `many` for an array, `one` for a row that must exist, `nullable` for a row that is `null` when missing, or `optional` for a row that is `undefined` when missing, and whether a row is the value of its only projection instead of a record.
  The same rows mode gives the same result to an executed query and to nested rows.
  `take`, `get`, and `pluck` keep `optional`, so `take().optional().get("a")` and `take().get("a").optional()` are the same query.
  - A query of a relation `many` starts with rows `many`, and of a relation `one` with rows `one` when the relation is required and `nullable` otherwise.
    A query of a table starts with rows `many`, and of a [singleton table](#queries-of-a-singleton-table) with rows `optional`.
  - The row of a query of a required relation is guaranteed, which the state of the query records apart from its rows mode.
    The relation guarantees only the record it relates, not one that also passes a filter, so `where`, `find`, and `findBy` end the guarantee and turn rows `one` of a guaranteed query into `nullable`, or `optional` for a query of values; `optional`, `nullable`, and `required` end it as well.
    So `field.form.where(...)` resolves to `null` without a matching record, while `required` before or after the filter keeps rows `one`.
  - A filter keeps the rows mode of a query whose row is not guaranteed, such as a query of `take` or `find`, which still rejects without a row: the order of `take`, `find`, and `where` never changes how a missing row is handled.
  - `take` turns `many` into `one` and adds `LIMIT 1`, keeping the offset and a limit of zero, so that `limit(0).take()` finds no row; a query of one row stays as it is.
  - `optional`, `nullable`, and `required` turn a query of one row into `optional`, `nullable`, and `one`, and reject a query of many rows.
  - The value of a missing row is never `null`, which would read as a `NULL` value: the method `nullable` rejects a query of values, and `get` and `pluck` turn rows `nullable` into `optional`.
  - `pluck` replaces the projections with one and makes the rows values, keeping the rows of the query apart from rows `nullable`; `get` is `pluck` followed by `take`.
  - `select` and `clearSelect` reject a query of values, at runtime as well as in types; `get` and `pluck` replace its projection, unless it is an aggregate query or a query of [`exists`](#exists).
  - The rows do not imply a limit: only `take` adds `LIMIT 1`, when it changes rows `many` to `one`, since a relation `one` and a query of `find` must detect several matches.
  - The result mode applies to an executed query and to packed nested rows; a query nested in a scalar subquery, `EXISTS`, a derived source, or SQL text keeps only its SQL.
  - The result type of a query state is the union of the results of every mode it allows, such as of a union of rows modes or of states; `$execute` infers the whole query, so a union of queries gives the union of their results.

## Filters

- An object condition takes, under the name of a relation of the table in the context of the query, an object condition on the related table: `EXISTS` of the query of the relation with `where` of the object, so an empty object matches any related record, and the conditions of one object apply to the same record ([decision](../decisions/expressions/relations-in-object-conditions.md)).
  - The value must be such an object: building the query rejects another one, such as `null`, a callback, an expression, a query, or a condition of `and`, `or`, or `not`.
  - A query of `from(table)` has no relations, so the name of a relation is an unknown column there.
  - `whereDefined`, `find`, `findBy`, and `matches` take only columns.
- Objects of column values in `and`/`or`/`not` stay unresolved `values` nodes until `where` or `having` resolves them against the source and the relations of its query; the compiler rejects an unresolved one.
- `matches` is a Boolean expression of an object of column values over the references it receives, so it needs no `where` and refers to their columns whichever query it is used in.
  - Each key takes the source and the key of the column reference of the same name, and `matchColumn` of `query/resolve-values.ts`, which `where` calls too, matches its value; a key without a column reference rejects at runtime, and so does a value that a condition rejects as not an object of column values, which would otherwise read as `TRUE`.
  - Types cannot infer the table from references with relations, so they read the columns from the type of the references, as the keys whose values are expressions.
  - They check the object by its own keys, so that a further call does not pay for a constraint of the values of every column ([decision](../decisions/expressions/matches-checks-own-keys.md)).
  - The result is `boolean`, with `null` when a matched column or value can be `NULL`, or a custom `eq` returns it; matching `null` of a column without [conversions](types.md#values-of-null), or a value that the conversions of the column pass as `NULL` when its `eq` is that of `equalityOperators` or it has none, is `IS NULL`, which is never `NULL`.
- Query filters are kept as separate `relation`, `scope`, and `user` predicates combined with `AND` at compilation; `where` adds only to `user`, so a user `OR` never bypasses the relation filter.
- `none` is a filter of the query, as `where` is: it sets `user` to `FALSE`, which absorbs the conditions of `where` before and after it, ends the guarantee of a row as `where` does, and marks the filters with `none`, which [a `Db`](#queries-of-a-db) reads.
  Its SQL, such as of `toSQL`, `$compile`, and a nested query, filters by `FALSE`, so an update and a delete of its rows have their restriction; a filter that is `FALSE` for another reason, such as of `in([])`, has no mark ([backlog](../backlog/empty-changes-and-none.md)).
- A condition rejects, also at runtime, a value that is not an object of column values, such as `false` or an array, and an object without keys that is not plain, such as a `Date` or an instance whose values are getters: without keys it would read as an empty object, which is `TRUE`, and `where(false)` would select every row.
  It also rejects an instance of `SqlFragment` or `SqlQuery` of `kern-db`, whose properties would read as columns.
  An instance of a class with fields stays an object of column values, as types take it, since `where` resolves its keys against the columns and the relations of its source, and an empty plain object, of any realm, stays `TRUE`.
- An object of column values rejects `undefined` at runtime when `where` is called, naming the column, unless the type of the column replaces `eq`, which receives it; types reject it only with `exactOptionalPropertyTypes` ([decision](../decisions/expressions/undefined-in-object-conditions.md)).
- `whereDefined` is `where` of an object of column values without its columns of `undefined`, also of a column whose type replaces `eq`; it takes no other condition, and its types take `undefined` also with `exactOptionalPropertyTypes`.
  Without values, it is `where({})`: it filters out no row, so `update` and `delete` [still require a restriction](mutations.md#rows-to-change), but it changes the state of the query as any filter does, so that types, which cannot tell whether a value is `undefined`, agree with the runtime.
- The callback of `where` types a literal that it returns by its column, such as of an enum, so `where` takes its filter as `QueryWhereFilter`, a conditional type of the state of the query, which TypeScript resolves before it types the body of the callback, once for every overload ([decision](../decisions/expressions/where-filter-type.md)).
  - On a query that the overload that keeps its state rejects, such as of a required relation or of a helper, a literal requires an object or a callback with a parameter: the query resolves the type parameter of that overload to its constraint, which has no columns, and TypeScript types a callback without parameters by it, for every overload.
- `where`, `and`, `or`, and `not` take a query of a table of one Boolean value as a condition, such as `not(form.fields.exists())`, as an expression takes it as an operand ([queries in expressions](#queries-in-expressions)).
  Only types check that the value is Boolean: at runtime, as for an expression, PostgreSQL rejects a predicate of another type, such as in `WHERE` or `NOT`.

## Queries in expressions

- An expression takes a query of a table of one value, such as of `get`, of an aggregate, or of [`exists`](#exists), wherever it takes an operand: as a condition, an operand of an operator, such as `field.position.lt(form.fields.max("position"))`, a value of an object condition, an item of the list of `in`, the fallback of `coalesce`, an operand of a [function of expressions](types.md#functions-of-expressions), a value of `param` with an expression, and a value of an [insert or an update](mutations.md#values).
  A [sort key](#sorting-and-pagination) takes it too, and so does the value that a callback of `get`, `pluck`, or an aggregate method returns ([nested queries and relations](#nested-queries-and-relations)).
  A query of `exists` is `EXISTS` of its rows, and another query a scalar subquery of its value.
  - The query keeps its `Db`, which must be the `Db` that runs the statement, as for a nested query of a selection.
  - At runtime, it rejects the queries of a shape that types reject: a query of records or of rows `many`, and a query of `$select`, a [query of `map` or `transform`](#converting-results), a mutation, and a query of SQL text.
    The modules of expressions recognize a query by the method of the symbol key `operandNode` of `expression/expression.ts`, which every class of queries has, since the queries import those modules; the method of `SelectQuery` returns the node of the query in an expression, and the others reject the query.
    An expression has the method too, so that `toValueNode` recognizes either by one lookup of the symbol, which it writes out rather than calling `isOperandSource` ([decision](../decisions/expressions/operand-recognition.md)).
  - Types check the value of the query, as they check the values of an expression operand, rather than its SQL type.
- Types type a query by its value in an expression, `ScalarValue` of `query/operand.ts`: the value of an aggregate query, such as `boolean` of `exists` and `boolean | null` of `some`, and of a query whose row a required relation guarantees, such as of `field.form`; the value or `null` of another query, such as of `get`, which is `NULL` without its row whatever its rows mode.
  A query has this value as a member for types only, from which `and`, `or`, `not`, and the operators infer it for each operand.
- `ScalarOperand` accepts an expression or a query of one value, as in counting, sorting, and grouping.
  `TypedOperand` requires the runtime type of the value for operations that decode it.
- Types take a query in an expression as `ScalarQuery`, an interface of the state, the value, and two methods of a query, `exists` and `[operandNode]`, rather than as a query, which would compare every method of the query.
  So they reject a copy of a query, whose type lacks its methods, but not a copy of a value of type `ScalarQuery`, whose type has `exists`; at runtime, such a copy is a value of a parameter, or an object of column values in a condition, whose keys `where` rejects as unknown columns.
- `Operand`, the operand of the built-in operators, includes `ScalarQuery`, and `OperandValue` reads the value of a query without inferring it from `ScalarQuery`, which would add instantiations to each call of an operator.
  An object condition reads the operand of the `eq` of `equalityOperators` from the type of its column, which costs less in types than inferring it from the method of the column ([decision](../decisions/expressions/object-condition-operand.md)).
  For another `eq`, such as one of `withOperators`, it infers the operand from the method and requires a predicate as its result.
- `in` takes a query of values of a table of any rows, such as of `pluck`, beside a list, as `IN` of the statement of the query, which keeps its order, limit, offset, [`distinct`](#distinct-rows), and [`distinctOn`](#first-row-of-each-group); the statement of a query of `exists` or of an aggregate has one row.
  - The query keeps its `Db`, as a query in an expression does.
  - At runtime, `in` rejects a query of records, and a value other than an array or a query of a table, such as an expression or a query of `$select`.
    It recognizes a query by the method of the symbol key `valuesQueryNode` of `expression/operators/equality.ts`, as an expression recognizes an operand by `operandNode`; only `SelectQuery` has the method, since `in` rejects every value other than an array and a query of a table, so the other classes need no method that rejects them.
  - Types take the query as `ValuesQuery` of `query/operand.ts`, an interface of the state and the method `exists`, as `ScalarQuery` is, and type its values by the result of its state, without `NULL` of a missing row, since `IN` of no rows is `FALSE`.
  - `in` has one signature of a union of a list and a query, so that the error of a wrong list describes the list without the cost of overloads in types ([decision](../decisions/expressions/in-signature.md)).
- `sql` takes a query of a table of any rows and value, also of records or of rows `many`, as a subquery in SQL text, as [types](types.md#parameters-and-sql-fragments) describe; a query of one value there is the operand that it is in an expression.
- `expr` of a query of one value gives an expression of the value with the operators of its type, such as `form.fields.count().expr().gt(3)`, so that the value stands on the left of an operator; the expression has a type, so `select` takes it.
  - It holds the node of the query in an expression: it keeps the `Db` of the query, is `NULL` without its row whatever the rows mode, and rejects the queries that an expression rejects, at runtime and in types.
    The type of the projection of the query decodes its value and gives the operators: that of the column or the expression of `get`, `pluck`, and the aggregate methods, the type of a count, of the sum of `smallint` and `integer` values, or the Boolean type of `exists`.
  - A query is not an expression: it executes, keeps its `Db` and the relations it uses, and takes `where`, `orderBy`, and `coalesce` after an aggregate.
  - It takes the query from `this`, as the other methods do, and the operators are neither methods of the query nor functions of their own ([decision](../decisions/expressions/expr-of-queries.md)).
- The `valueType` part of the state holds what the type of the value gives, its operators and the values that it encodes, which `get`, `pluck`, the aggregate methods, and `exists` set, and which `coalesce` reads too.
  - `SelectQueryState` types the part as `unknown`, and only the states of `expr` and `coalesce` narrow it, so that a query compared with another state, such as a nested query or an operand, does not instantiate the operators of its type.
  - The type of a column or an expression gives the part as an object of two members rather than as parameters of an alias of a state, which TypeScript instantiates with each new mapper; those of a count and of `exists` are interfaces, which it does not instantiate.
  - The mark of `TypedExpression` holds the operators, from which the state of an expression reads them.
  - These choices limit the cost of a query that does not call `expr` ([decision](../decisions/expressions/value-type-part.md)).

## Finding by a key

- `find` and `findBy` are `where` of the values of a key that makes a query of many rows a query of rows `one`, in one derived query, so they apply to a query of any rows, kind, and value, such as of a relation or after `pluck`: the query of rows `one` rejects with `NotFoundError` without a row, and a query of one row keeps its rows mode, such as `optional`, after the filter ends the guarantee of its row.
  - The values of a key match at most one row, so they add no limit, unlike `take`, and keep the limit and the offset of the query; the query rejects several rows, such as where the database lacks the key or a value depends on the row, such as ``find(sql`id`)``, as a query of a relation `one` does.
    Without a limit, a [mutation](mutations.md) tells a query of `find` and `findBy` from one of `take`, whose rows it cannot limit.
  - `find` takes the values of the primary key in the order of its columns, as `keys.primaryKey` of the table lists them; `findBy` takes an object of the columns of exactly one key, primary or unique, in any order.
  - A value is what `where` takes for its column, such as a column of the parent row of a nested query, but never `undefined` or a value passed as `NULL`, even where the `eq` operator of the column takes it: the columns of a unique key may be nullable, and `IS NULL` matches several records.
    `null` is such a value, unless the [conversions](types.md#values-of-null) of the column pass it as another value.
  - `findBy` reads the keys and values of its object when it is called, into an object of column values of its own.
- Types read the keys from `TableKeys`, as `IsKey` does.
  - `find` takes values of type `never` on a table whose type tells no primary key, such as a table without one or a table typed as `Table<Name, Columns>`.
  - `findBy` infers the columns of its object and checks them with `IsKey`, with an error at the call; a union of objects of the keys would accept the columns of two keys together.
    It takes only the keys that the type of the table tells, and any columns on a table of `any`, such as of `AnySelectQuery`.
- At runtime, `find` rejects a table without a primary key and a number of values other than the number of its columns, `findBy` rejects columns that `isKey` does not take for a key, and both reject `undefined` and a value passed as `NULL`.
- A query of `find` or `findBy` keeps the key for [`upsert`](mutations.md#upserts), as a [query of a singleton table](#queries-of-a-singleton-table) keeps the key without columns:
  - In types, its state is `FoundState`, which has the part `foundKey` of the columns of the key outside of `SelectQueryState`, so that every change of the state by `ChangeState` drops it; the methods that keep the state, such as `where`, `orderBy`, the row locks, and `use`, keep the part too.
  - The part is the columns themselves, so that `upsert` takes the values by the key of the query.
    A member of an object of the columns beside them keeps a query of one key from standing for a query of another, even of a key of more columns, such as a query of `id` for one of `tenantId` and `id`; it does so also where TypeScript compares the members of a state and without `strictFunctionTypes`.
    So a union of queries of `find` and `findBy` by different keys is a union of different states, which rejects the methods that change the state, such as `select` and `get` ([decision](../decisions/queries/state-changing-methods-on-unions.md), [backlog](../backlog/unions-of-queries-of-find-and-findby-by-different-keys.md)).
  - `FoundState` is an interface of every part of the state rather than `ChangeState` with the part, so that `find` and `findBy` cost fewer instantiations ([decision](../decisions/mutations/upsert-types.md)).
  - At runtime, its node keeps the values of the key as `foundKey` only after a query of a table without clauses; every method that derives a node from it drops them, apart from [`comment`](#comments), which labels the statement without changing the query, whereas `use` returns the query of its callback, such as the query itself.

## Queries of a singleton table

- A query of a [singleton table](schemas.md) starts as a query of its row in rows `optional`, as of `find` of a key without columns: a schema, a `Db`, and `from` start it so, whereas a query of a relation to the table starts in the rows mode of the relation.
  - It adds no limit, as a query of `find` adds none, so it rejects a second row, such as of a table without its unique index, and a [mutation](mutations.md#rows-to-change) tells it from a query of `take`.
  - It takes the methods of a query of one row: `optional`, `nullable`, `required`, `get`, `find`, `findBy`, the aggregate methods, and `exists` apply to it, `take` keeps it as it is, and `all`, `limit`, `offset`, `distinct`, and `distinctOn` reject it, in types and at runtime.
- In types, its state is `SingletonQueryState`, `InitialQueryState` of rows `optional` with the part `FoundKey<never>`, so that [`upsert`](mutations.md#upserts) applies to it as to a query of `find`, and the methods that change the state drop the part, as they drop it after `find`.
  - The entries of a schema and a `Db` type a query by `TableQueryState` of its table: `InitialQueryState`, `SingletonQueryState`, or their union where the type of the table does not tell whether it is a singleton.
    It is distributive over the `singleton` of the type of the table, so that a table of a generic type gives the state of the constraint of its `singleton`; but TypeScript defers it for such a table, as for the tables of a schema of a type parameter, so that the table of the state is not the type of the table, and `insert` rejects values of `InsertValues` of that type.
  - `from` types its query by overloads of those states rather than by `TableQueryState`, so that a query of a table of a generic type, such as `from(table)` of `T extends typeof form`, has a state of `T` itself.
  - `TableQueryState` is a conditional type of the table, which costs the first use of an entry and the first comparison of two `Db` types more instantiations than `InitialQueryState` alone, whereas the methods of a query cost the same ([decision](../decisions/schemas/singleton-tables.md)).
- At runtime, its node keeps the values of the key without columns, an empty object, as `foundKey`.
  `isTableQuery` takes it for a query of a table without clauses by the rows mode that its table starts with, so that `insert`, `find` and `findBy`, which keep their key, and `sql`, which interpolates the name of the table, take it as such.

## Sorting and pagination

- `orderBy` adds sort keys after those of earlier calls, and applies to a query of any rows: sorting a query of one row is the same as sorting it before `take`.
  - Column keys, objects with directions, and callbacks can appear in any order, and each callback contributes its keys at its position.
    The last [overload for mixed arguments](../decisions/queries/mixed-sort-keys.md) gives callbacks the columns and relations even when the query type does not specify a result mode.
  - A string names a column, sorted in ascending order, and an object gives columns with their directions in the order of its keys, which JavaScript gives to integer-like keys first.
  - A direction is `asc` or `desc`, optionally followed by `nulls first` or `nulls last`, in lower case.
    The columns and directions of an object are checked at runtime too, since TypeScript accepts a computed key of type `string` as any column.
  - The callback receives the columns and the relations of the table, as the other callbacks of a query do ([nested queries and relations](#nested-queries-and-relations)).
  - The callback returns a sort key or an array of them: an expression or a query of one value, sorted in ascending order, or an `Ordering` made by `asc`, `desc`, or `orderBy` of one, which its class tells apart from them.
    An expression without a type sorts too, since sort keys are never decoded.
    A query is the sort key that it is as an operand of an expression ([queries in expressions](#queries-in-expressions)): a scalar subquery of its value, or `EXISTS` of its rows, and `asc`, `desc`, `orderBy`, and the callback reject the queries that an expression rejects.
  - The second parameter of the callback holds expressions over the nodes of the projections selected when `orderBy` is called, so a sort key of a selected field is its projection; a later selection that replaces the field leaves the order on the old expression.
    A field of an aggregate or of `exists` is an expression of its query whose node holds the field, by which lowering finds the projection of the field, so that the statement sorts by it and evaluates the query once: only lowering creates the scalar subquery of an aggregate and `EXISTS` of a query.
    Lowering identifies the selected field rather than its query: each projection of a query is a subquery of its own, which PostgreSQL evaluates apart, so a query selected under several keys has a value under each, such as of `random()`.
    A sort key of the query held apart, such as in a variable, is a subquery of its own too.
    A field of nested rows throws when it is read: nested rows are JSON, which PostgreSQL cannot sort by, and types do not tell them from expressions; so does a field of an aggregate or of `exists` that [`map` or `transform` converts](#converting-results), which holds nested rows too.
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
  Without groups it rejects a possible aggregate by the same conservative check as `none` (`query/may-aggregate.ts`).
  The caller must supply a deterministic order.

## Rows after the values of sort keys

- `after` and `before` keep the rows that come after, or before, the values of the sort keys of a query in its order, such as the records after the last record of a page (`query/keyset.ts`).
  They are filters apart from pagination: they keep the order, the limit, the offset, and the fields of the query, and read no cursor.
  - Each call builds a condition from the current sort keys and adds it to the `user` filter as `where` does.
    A later `orderBy` or `reverseOrderBy` leaves that condition unchanged.
  - Like `where`, they end the guarantee of the row of a required relation, with the same two overloads, apply to a query of any rows, kind, and value, also after [`map`](#converting-results), and restrict the rows of an aggregate query and of `exists`.
  - The values are an object by column key, `SortKeyValues`, of which each sort key reads its own property, as an object condition reads its keys, so that a column named as a member of `Object` is not read from the prototype.
    The other properties are ignored, so that a record of the table, also with other fields, and the columns of the row of a parent query are such objects.
    A value is one that the type of its column encodes, `null`, an expression, such as a column of the row of a parent query, or a query of one value.
  - Types do not track the order of a query, so every property of `SortKeyValues` is optional, and they check only the values of the columns that the object gives; the runtime rejects an object that lacks the value of a sort key, also one of `undefined`, naming the column ([decision](../decisions/queries/rows-after-the-values-of-sort-keys.md)).
  - The query must have an order, and each of its sort keys must be a column of its table, also one given as a selected field, whose expression is the column, or the rank of `NULL` of such a column right before it; the runtime rejects a query without an order and a sort key of another expression, such as of a relation, an aggregate, or SQL text ([backlog](../backlog/expressions-as-sort-keys-of-after-and-before.md)).
  - The rows that tie with the values in every sort key are left out, so the sort keys must identify a row, such as by ending with the primary key, for the rows after a record to be all the rows that follow it.
- `before` is `after` in the opposite order, of the opposite directions and places of `NULL`, so it keeps the rows before the values without changing the order of the query, in which the rows nearest to the values come last.
- `NULL` has the place that PostgreSQL gives it: after the other values in ascending order and before them in descending order, unless the sort key says `nulls first` or `nulls last`.
  - The value that the type of a nullable column passes as `NULL`, `null` unless the type converts it with `transformWithNull`, is the place of the rows of `NULL`, which tie with each other, as they do in `ORDER BY`.
  - A column that is not nullable has no such place: the runtime rejects a value passed as `NULL` for it, and an expression that is `NULL` for it compares as unknown, so the condition keeps only the rows that the sort keys before it put after their values.
  - Whether a value is `NULL` is known when the method is called for a value that the type of the column encodes and for a column that is not nullable of a table; for another expression only PostgreSQL knows, so the condition of a nullable column compares both, and its rows tie by `IS NOT DISTINCT FROM`.
- The rank of `NULL` of a column is `isNull()`, `isNotNull()`, or the negation of either as a sort key right before the column, such as `orderBy(row => [row.score.isNull(), row.score, row.id])`, which sorts the rows of `NULL` apart, as the place of `NULL` of the column does, and lets an index of the rank and the column, such as `((score IS NULL), score, id)`, start the scan of a page at its values where the rows of `NULL` come after them ([decision](../decisions/queries/rows-after-the-values-of-sort-keys.md#a-rank-of-null-chosen-by-the-order)).
  - Both the implicit checks for nullable sort columns and an explicit rank must distinguish `NULL` from every other value, which a test of a [composite column](../backlog/composite-sort-columns.md) cannot guarantee.
  - The rank and the column read the value of the column.
    The rank of a known value follows from whether it is `NULL` and the test in the order.
    For a value whose `NULL` only PostgreSQL knows, the condition applies the same test to the value, including any negation.
    Within a rank the rows of `NULL` tie, so the column is compared only for a value that is not known to be `NULL`.
  - The rank is never `NULL`, so the condition compares it with the column and the sort keys after them as rows, `(score IS NULL, score, id) > (FALSE, $1, $2)`; where no rank comes after that of the value, the condition selects the rows of its rank instead, such as `score IS NULL AND id > $1`, which the index bounds by every column, while a comparison of the rank that leaves out the column bounds only the rank.
- The condition compares adjacent sort keys of one direction as rows, such as `(a, b) > ($1, $2)`, and joins the others as alternatives, `a > $1 OR (a = $1 AND ...)`; where alternatives follow the first sort keys, it adds their bound, `a >= $1 AND (a > $1 OR ...)`, so that an index of the sort keys starts its scan at the values ([decision](../decisions/queries/rows-after-the-values-of-sort-keys.md)).
  - A nullable column without its rank whose rows of `NULL` come after the values is compared as alternatives, `a > $1 OR a IS NULL`, which an index bounds only by the sort keys before it, so the query must sort by the rank before the column for an index to bound it.
  - A rank of a column that is not nullable is the same for every row, so the condition compares the column alone.
  - The rank continues the comparison of rows of the sort keys of its direction before it, `(rank, score IS NOT NULL, score, id) > ($1, TRUE, $2, $3)`, rather than selecting the rows of its rank, which an index would bound only by the sort keys before it.
  - `NULL` of a rank that comes before the other rank, such as of `row.score.isNotNull()` in ascending order, is compared without the column, `(score IS NOT NULL, id) > (FALSE, $1)`, which an index bounds only by the rank, so PostgreSQL reads the rows of `NULL` before the values too; so does `NULL` of a rank that comes last after sort keys of its direction, within their values ([backlog](../backlog/index-bounds-of-nullable-sort-keys.md)).
  - A value is in the condition once for each comparison of its sort key, up to three times, and up to four times for a column after its rank, as a parameter of its own or as its expression, so a query given as a value is a subquery at each place, and a volatile expression has a value at each.
- The rows that `groupBy` and `distinct` read are filtered before them, which keeps the groups and the distinct rows after the values, since a sort key that is a column has one value in each group and is one of the fields that `distinct` compares.
  `distinctOn` chooses the first row of each group among the rows that pass the filters, so a filter by the values would change the first rows rather than keep those after the values: `after` and `before` reject a query of `distinctOn`, and `distinctOn` rejects a query of them, which its node marks with `keyset` ([backlog](../backlog/first-rows-after-the-values-of-sort-keys.md)).

## Text of sort columns

- `withSortKeyValues` in `query/derived/sort-key-values.ts` pairs each item of a query of many rows with the PostgreSQL text of its sort columns by column key, with `null` for SQL NULL ([decision](../decisions/queries/pages-of-a-list.md)).
  It returns a `TransformedQuery`, so it closes the selection and the order, preserves the binding and nests as `transform` does.
  It rejects `distinct`, `distinctOn`, groups and possible aggregates, since extra projections or filtering before grouping can change the rows.
- The columns are those of `getKeysetColumn` in `query/keyset.ts`, shared with `after` and `before`, once per column key even with a NULL rank or a repeated key.
  A scalar field of the column without a read expression supplies its text by position.
  Any other column gets a separate projection of the column itself without a read expression, under a fresh key for SQL alone ([result decoding](sql.md#result-decoding)).
- `createKeysetAnchor` requires exactly those keys, each with a string or, for a nullable column, `null`.
  It creates expressions of parameters without application encoding, cast to the declared cast type of each column.
  The keyset filter sees the parameter's nullness through the cast.
  The type and session settings must give a PostgreSQL output that its input function reads as the same value.
  An optional symbol key in `SortKeyText` keeps the text record from matching the all-optional `SortKeyValues` of a declared table directly.

## Distinct rows

- `distinct` makes a query remove the duplicates of its rows, as `SELECT DISTINCT`.
  It applies only to a query of many rows, in types and at runtime, since a query of one row must find a second row to reject it, which `distinct` could hide.
  - It compares the fields that the query selects when it compiles, as PostgreSQL compares a select list, so `select` and `pluck` apply before and after it, `get` after it, and `get` and `pluck` replace what it compares; a fixed field has no projection, so it is not compared.
  - It keeps the state in types, as `limit` does, so that a conditional call assigns the query back to its variable and gives no union of states, which `select` and the other methods that change the state would reject.
  - A helper that calls it passes types when it is applied to a query of one row and fails at runtime, as a helper that paginates does, since its effect does not record it.
- A query of `distinct` that SQL cannot give the rows of rejects at lowering, wherever it is, with an error that names the reason:
  - A query without fields that SQL selects, such as without a selection or of only fixed fields: PostgreSQL has no `SELECT DISTINCT` without a select list, and such a query has nothing to compare.
  - A field of nested rows, also of an aggregate or of `exists` that [`map` or `transform` converts](#converting-results): nested rows are JSON, which PostgreSQL cannot compare.
    A field of an aggregate or of `exists` without a conversion is a scalar, compared by its value.
  - A sort key other than a selected field, as [SQL generation](sql.md#statements) tells them by the same column or the same expression node: duplicates can differ in its value, so PostgreSQL rejects it, and in packed rows, whose sort keys become projections of their derived source, it would be compared too and leave duplicates.
- The [aggregate methods](#aggregates) and [`exists`](#exists) read the distinct rows of the fields that the query selects when they are called, such as the number of the distinct pairs of two columns for the total of a page, which `countDistinct` of one column does not give.
  They replace the fields, so the node of the query keeps them in `distinctFields`, from which lowering builds a derived source of the rows, as [SQL generation](sql.md) tells.
  - The argument of an aggregate must be a selected field, by the same column or the same expression node, as a sort key must be, since duplicates can differ in any other value; lowering rejects another argument wherever the query is.
    The callback of an aggregate method does not receive the selected fields, so it gives a selected expression only by the node of the expression held apart.
  - Lowering checks the query of those fields as it checks the query that selects them, also its order, which `count()` and `exists` do not depend on.

## First row of each group

- `distinctOn` makes a query keep the first row of each group of its rows with equal values of its keys, in the order of the query, as `SELECT DISTINCT ON`, such as the latest submission of each user.
  - Its keys are column keys, or a callback that returns a key or an array of them, each an expression or a query of one value, with the second parameter as in [`groupBy`](#groups); each call adds keys after those of earlier calls, and a call without keys rejects at runtime, since an empty list built in code would keep every row.
  - `NULL` values of a key are one group, as PostgreSQL compares them.
  - It applies only to a query of many rows, in types and at runtime, and keeps the state in types, as `distinct` does.
  - It is a method apart from `distinct`, since `distinct` of an empty list of keys built in code would compare every field.
- The order of the query chooses the first row of each group and is the order of the rows, so an order that sorts by a value other than the keys must sort by all the keys before it, in any order and directions, as PostgreSQL requires; lowering rejects another order, wherever the query is, with an error that names the rule.
  Without an order, each group gives any of its rows, and an order of only keys may omit some, which PostgreSQL adds.
  - A sort key is a key when it is the same column, or the same expression node that a projection of the query has, as [SQL generation](sql.md#statements) tells them, so that both compile to the same column or position.
    Another expression may compile at each place with parameters and aliases of its own, so PostgreSQL may find the two unequal; lowering checks the order before packing, which would add the expression to the projections of its derived source and make both positions, so that the contract is the same wherever the query is: a key of an expression that the query sorts by requires the query to select it, and a field that `clearSelect` or a later selection removes is no longer selected.
  - Lowering does not add the keys to the start of the order, which would hide that the rows are sorted by the keys first; rows in another order, such as the latest submission of each user, newest first, need a derived source of the first rows ([backlog](../backlog/first-rows-in-another-order.md)).
- The fields are not compared, so the query selects nested rows and fixed fields; a query without a field that SQL selects rejects at lowering, since PostgreSQL requires a select list with `DISTINCT ON`.
- A query of `distinctOn` that selects nested queries reads its first rows from a derived source where [SQL generation](sql.md#nested-rows) tells, so that its nested queries run only for the first rows.
- With [`groupBy`](#groups), it keeps the first group of each key, such as the most common value of each key.
- The [aggregate methods](#aggregates) and [`exists`](#exists) read the first rows, such as the number of the groups, or the sum of a column of the first rows in the order of the query, from a derived source of them, as [SQL generation](sql.md) tells.
  - They replace the fields, as of another query, and read the fields that the keys, the order, and the argument of an aggregate read through their projections, so that the node of the query keeps them in `distinctFields`; the source selects no other field.
    The source selects the keys, so an aggregate or `exists` needs no field that SQL selects, which the rows of the query need.
  - Lowering checks the order as it checks the order of the query that selects those fields; `count()` and `exists` do not depend on it.
  - The source evaluates the argument for every row that `DISTINCT ON` reads, also a query in it ([backlog](../backlog/queries-in-aggregates-of-first-rows.md)).
- `distinct` and `distinctOn` reject each other, and so do a [row lock](#row-locks) and `distinctOn`, since PostgreSQL rejects a lock with `DISTINCT ON`, and [`after` or `before`](#rows-after-the-values-of-sort-keys) and `distinctOn`.
  Types accept these calls, since they keep no part of the state for `distinctOn`.
- [`update` and `delete`](mutations.md#rows-to-change) reject a query of `distinctOn`, and `isTableQuery` is false for it.
- A helper that calls it passes types when it is applied to a query of one row and fails at runtime, as one of `distinct` does.

## Row locks

- `forUpdate`, `forNoKeyUpdate`, `forShare`, and `forKeyShare` make a query lock the rows it reads until its transaction ends, as the clauses of the same names of PostgreSQL ([PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)); a later call replaces an earlier one.
  - They keep the state in types, as `distinct` does, so that a conditional call assigns the query back to its variable and gives no union of states.
  - Types reject an aggregate query and a query of `exists` by `UnaggregatedQueryState` ([decision](../decisions/queries/row-lock-state.md)).
  - `noWait` adds `NOWAIT` and `skipLocked` adds `SKIP LOCKED`; `RowLockOptions` takes only one of them as `true`, and the methods reject both at runtime.
- A clause locks only the rows of its own query: PostgreSQL applies it to the sources of `FROM`, and a nested query is a subquery of the select list ([SQL generation](sql.md#nested-rows)), so a query names no tables to lock.
- A query locks its rows wherever it is: nested in a selection, such as a related record that its parent does not select, in a [query of `$select`](#queries-of-select), in an expression, among the values of `in` and of an [insert or an update](mutations.md#values), and interpolated into SQL text.
  Its statement holds the clause; a packed query holds it in the derived source that reads its rows, since PostgreSQL rejects it beside an aggregate, and that source needs no `OFFSET 0`, since PostgreSQL merges no source with a lock ([SQL generation](sql.md#nested-rows)).
- A statement locks the rows of the queries of its select list, its conditions, and its sort keys before its own rows, since the node of PostgreSQL that locks them does not project and takes its rows from the plan below it, which evaluates those queries ([source](https://github.com/postgres/postgres/blob/REL_18_6/src/backend/optimizer/util/pathnode.c)).
  - It locks its own rows in the order of the query; a query of the select list runs below the sort unless the query has a limit, so the related records of several rows lock in the order of the scan.
  - A nested query runs before the lock of the row of its parent, so with `skipLocked` it also runs, and keeps its locks, for a row that the query leaves out, and PostgreSQL goes on to the next row until it has the rows of the limit.
    A caller that must lock only the related records of the rows it takes must lock them in a later statement.
  - A query with an offset that selects nested queries stays on its table, as a query of `distinct` does ([SQL generation](sql.md#nested-rows)), since a derived page would lock its rows before its nested queries lock theirs.
    PostgreSQL locks the rows that an offset skips too ([PostgreSQL](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)), and on the table so do the nested queries of those rows.
- After waiting for a row that another transaction changed, PostgreSQL locks the new row, checks it against the filters, and evaluates the select list again ([source](https://github.com/postgres/postgres/blob/REL_18_6/src/backend/executor/nodeLockRows.c)), so the nested queries of a selection read and lock the related records of the new row, such as the record that a changed foreign key refers to.
  - The order there is the record of the old row, which stays locked, the new row, and the record of the new row, so a transaction that locks the record of the new row before the row can deadlock with it; no statement can keep the order, since only the wait tells the new row.
    A caller that requires the order must lock the record in a statement of its own, then the row, and compare the key; if it differs, it must roll back the transaction or a savepoint taken before both locks before it starts again, since locking the new record while it holds the row is the same order.
  - The lock of a query checks its own rows in the same way, so a filter of a nested query takes the new row into account.
  - Other parts of the statement read its snapshot, so a value that must see what a lock waited for must be read in a later statement than the lock.
    A nested query reads it too, so it does not find a record created after the statement started, which a concurrent transaction points a key at, and a required relation rejects with `RequiredRelationError`.
- A row lock applies only to a query that returns rows of its table:
  - The methods reject an aggregate query and a query of `exists`, as types do by the `aggregate` part of the state, also one that `map` converts.
  - They reject a query of `distinct`, [`distinctOn`](#first-row-of-each-group), or [`groupBy`](#groups), and `distinct`, `distinctOn`, `groupBy`, the aggregate methods, and `exists` reject a query with a lock when they are called; types accept these calls, since they keep no part of the state for a lock.
    PostgreSQL rejects a lock beside an aggregate, `DISTINCT`, and `GROUP BY`, and takes it in `EXISTS`, where it would lock only the first row found.
  - [Mutations](mutations.md#rows-to-change) reject a query with a lock.
- `$execute` rejects a select statement that locks rows at any depth without a statement where `isInTransaction` is `false`, as [`$lock`](transactions.md#locks) does; `compileStatement` tells it in `locksRows`.
  - A mutation holds the locks of its queries while it changes rows, so it runs without a transaction, such as to take the next jobs of a queue in one statement of `in` and `skipLocked`; an [update without values](mutations.md#values) changes no row, so it is rejected as a select statement.
  - kern-orm does not read the text of a statement of SQL text, which may change rows too, so it runs a query with a lock interpolated into it.

## Comments

- `comment(label)` starts the text of the statement of a query with `/* label */`, also in `toSQL`, and in `$compile` of the queries that it takes.
  Monitoring of PostgreSQL finds the statement by the label, such as `pg_stat_activity`, which truncates the text to `track_activity_query_size`, and the log.
- A query of a table, of `transform`, of `$select`, a mutation, and a [query of SQL text](sql-queries.md#comments) have the method.
- The comment belongs to the statement: only the query that runs the statement writes it, and the comment of a query nested anywhere, such as in a selection, a condition, `in`, the values of a mutation, a query of `$select`, or SQL text, is left out, so that a query with a comment can be nested as any other ([decision](../decisions/queries/comments-of-nested-queries.md)).
  - A query of the ORM holds the label in its semantic node, `QueryNode`, `RecordQueryNode`, or the `MutationNode` of a mutation.
    The two places that compile such a query as a statement, `compileToSQL` of `query/kind.ts` and the compilation of a `Db`, pass it to `compileStatement`; lowering does not read it, so no nested query writes one.
- A later call replaces an earlier one, and `null` removes it.
- Every query derived from a query with a comment keeps it, also of another class: an aggregate, `exists`, `find` and `findBy`, `map`, `transform`, and the insert, update, delete, and upsert of a query, and a mutation of its `select`, `get`, `pluck`, `map`, `transform`, and the action of `onConflict`.
  - It keeps the state in types and the values of the key of `find` and `findBy` at runtime, so that `upsert` applies after it, and an insert keeps its part `insert` of the state, so that `onConflict` applies after it.
  - A query of a table with a comment and no clauses is still a query of a table without clauses for `isTableQuery`, since a comment does not change the rows.
- `createComment` of `kern-db`, which the builder API exports to the ORM, rejects with `TypeError` a label of `comment` other than a string or `null`, a label with `/*` or `*/`, and a label with a NUL character:
  - a value of another type would reach SQL as the string it converts to, and `undefined` would remove a comment by mistake;
  - `*/` would end the comment early, and `/*` opens a comment nested in it, as PostgreSQL nests block comments, whose end leaves the outer comment open over the statement ([PostgreSQL](https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-COMMENTS));
  - PostgreSQL rejects a NUL character in the text of a statement.
    `addComment` of `sql/comment.ts` of `kern-db` writes a space before `*/`, so a label that ends with `*`, `/`, or `-` stays in the comment, and PostgreSQL ignores a placeholder in a comment, such as `$1`, which the drivers send as they are.
- `pg_stat_statements` computes the identifier of a statement without its comments, so statements that differ only in their comments share an entry, which shows the text of the first of them ([PostgreSQL](https://www.postgresql.org/docs/current/pgstatstatements.html)).

## Aggregates

- An aggregate method makes a query of the value of an aggregate function over the rows of the query, as a value of rows `one`, whatever its rows and value, unless it is an aggregate query or a query of [`exists`](#exists): it replaces the projections with the projection of the aggregate and ends the guarantee of the row, since an aggregate query always returns one row.
  - `count` without an argument is `count(*)`; with a column or an expression, `count` and `countDistinct` count its values other than `NULL`, each distinct value once for `countDistinct`.
  - `min`, `max`, `sum`, `avg`, `every`, `some`, and `stringAgg` call `min`, `max`, `sum`, `avg`, `bool_and`, `bool_or`, and `string_agg`, whose value is `NULL` without values other than `NULL`, which the type of the aggregate decodes, to `null` unless it [decodes `NULL` to a value](types.md#values-of-null).
  - The argument is a column key or a callback that returns an expression with a type or a query of one value, as of `get` and `pluck`.
    The callbacks of `count` and `countDistinct` can also return raw SQL.
    Types do not check that PostgreSQL has the aggregate for the type of the argument, such as `sum` of `text` or `max` of `uuid`, which PostgreSQL rejects when the statement runs.
- A count is a `bigint` of PostgreSQL decoded as a number, with the operators of `orderingOperators`; a count outside the safe integer range of numbers fails to decode with `ResultDecodeError`, and a fragment of `sql(t.bigint)` gives a `bigint`.
- The type of the argument decodes the value of the other aggregates, which PostgreSQL writes as it writes the values of the argument, also where its SQL type differs, such as the `bigint` sum of `integer` values, the `numeric` sum of `bigint` values, or the `text` maximum of `varchar` values; so a type derived with `transform` keeps its values, such as a `Date` of `max`.
  The [read expression](types.md) of the type of the argument reads the value in that SQL type too, so it must take it, as `-value` takes the `numeric` average of `integer` values.
  - The average of `smallint` and `integer` values is a `numeric`, which they decode with its fractional part; the average of a type whose decoding cannot read a fractional value, such as one that decodes a `numeric` as a `bigint`, fails to decode with `ResultDecodeError`.
  - `avg` rejects a type of the cast type `bigint` when it is called, since PostgreSQL averages its values as a `numeric`, which can have a fractional part that a type of `bigint` values cannot represent; an expression of a type that can represent fractional values, such as `sql(t.doublePrecision)` of the column, averages them.
    Types do not tell it, as they do not tell an aggregate that PostgreSQL lacks for a type.
  - The sum of `smallint` and `integer` values is a `bigint`, whose text `sum` checks before the type of the argument decodes it: a sum outside the safe integer range of numbers fails to decode with `ResultDecodeError`, as a count does.
    Its type has the operators of their type.
    `sum` rejects such a type with a [read expression](types.md) when it is called: the type decodes the result of the expression rather than the text of the sum, which the check reads, so a sum that a number cannot hold would decode without an error; a `sql` fragment of the column with a type of the `bigint` sum sums its values.
- It aggregates the rows that the filters, the limit, and the offset of the query choose, so a limit or an offset gives the aggregate of the rows of the page, which the order of the query chooses, and the limit of `take` before it gives the aggregate of at most one row, as does the key of `find` or `findBy` unless a value depends on the row.
  A query of [`groupBy`](#groups) has one such row for each group, a query of [`distinct`](#distinct-rows) one for each distinct row of its fields, and a query of [`distinctOn`](#first-row-of-each-group) its first rows.
  - The rows are those of the source of the query rather than of its select list, so a selected aggregate function or set-returning function, which changes the rows of the query, does not change the rows that it aggregates, also after `distinctOn`; after `distinct`, the fields that it compares choose the rows.
  - `count()` ignores the order, since the number of the rows of a page does not depend on it.
  - `stringAgg` joins the values in the order of the query; the other aggregates do not depend on the order of their rows.
- The methods that keep the rows apply to an aggregate query as they apply before it: `where`, `find`, and `findBy` restrict the aggregated rows, and `orderBy` changes the rows of a page and the order of `stringAgg`; `limit` and `offset` reject it as a query of one row, so they come before the aggregate.
  The callback of `orderBy` receives the aggregate as the value of the query, and sorting by it fails in PostgreSQL with a limit, an offset, or `stringAgg`, and has no effect otherwise.
- `get`, `pluck`, the aggregate methods, and `exists` reject an aggregate query, at runtime as well as in types, also after the methods that keep its value, such as `where` and `coalesce`: its rows `one` are the aggregated rows without a limit, so a value of a row would decode several rows as one, and another aggregate would aggregate those rows rather than the row of the aggregate.
  - The `aggregate` part of the state tells an aggregate query or a query of `exists` in types, and a state that may be of one, such as `QueryStateOf<T>`, rejects them too ([decision](../decisions/aggregates/aggregate-part-of-state.md)).
  - At runtime, the methods and lowering recognize an aggregate query by the projection of its aggregate, which only the aggregate methods select and `coalesce` keeps, so the node has no part for it.

## Aggregate functions

- The [aggregate functions of expressions](types.md#aggregate-functions) select several aggregates in one statement, whereas an aggregate method makes a query of its own value.
- A query that holds one is no aggregate query: `isAggregateQuery` recognizes only the projection of an aggregate method, so its node and state have no part for it, and it keeps its fields, rows, and clauses as any query does.
  - It is what SQL gives: PostgreSQL returns one row of the aggregates, so rows `many` give an array of that row, and `take` gives the record.
  - A limit and an offset apply to the row of the result rather than to the rows that it aggregates, so `.limit(10).select(() => ({ total: count() }))` counts every row, unlike `.limit(10).count()`, which reads the rows of the page from a derived source.
- Types and lowering do not check where an aggregate stands, so PostgreSQL's errors apply: it rejects an aggregate in `where` and in the values of `update`, beside a row lock, and beside a column.
- PostgreSQL assigns an aggregate to the query that holds it, unless its arguments and its filter refer only to the sources of enclosing queries, also through a query nested in them, and then to the innermost of those queries ([PostgreSQL](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES)); a column of a query nested in them, which is its own, does not count.
  It applies to a function as it is written: one of only a column of the parent row of a nested query, such as `sum(form.position)` in a query of its fields, aggregates the rows of the parent query, whereas an aggregate method reads such an argument from a derived source and aggregates the rows of its own query ([SQL generation](sql.md)).

## Groups

- `groupBy` makes a query give one row of each group of its rows, as `GROUP BY`, whose fields read the [aggregate functions](#aggregate-functions), and `having` filters the groups, as `HAVING`.
  - `groupBy` adds keys after those of earlier calls: column keys, or a callback that returns a key or an array of them, each an expression or a query of one value, with the second parameter as in [`orderBy`](#sorting-and-pagination), whose field of nested rows or fixed field throws when it is read.
    A string always names a column, never a selected field, since the key of a field names only the field of a record ([decision](../decisions/aggregates/group-keys-name-columns.md)).
    A call without keys rejects at runtime, since an empty list built in code would leave the rows ungrouped.
    Each key must be an ordinary expression; grouping sets, including `()`, `ROLLUP`, and `CUBE`, are outside the contract, also when written in a SQL fragment.
  - `where` keeps filtering the rows, wherever it is in the chain.
  - `having` takes what `where` takes, and is stored as `having` of the node, apart from the filters, combined with `AND` across calls.
    It requires an earlier `groupBy` at runtime only; types accept its call without one.
    Like `where`, it ends the guarantee of a required relation, so it has the same two overloads.
  - The second parameter of its callback holds the references to the selected fields, as in [`orderBy`](#sorting-and-pagination), with the operators and the values of the types of their fields, such as `having((submission, selected) => selected.submissions.gt(1))`, or the expression of the value of a query of `get` or `pluck` with the operators of `valueType`.
    After an aggregate method, `exists`, or `map`, whose fields are not those of the groups, it is `undefined`, so that a condition cannot read the aggregate of an aggregate method, which in `HAVING` would aggregate the rows of a group.
    A field of nested rows or a fixed field throws when it is read.
- `groupBy` derives a state whose `aggregate` part is `false & Grouped`, retaining its rows, kind, and other parts while narrowing directly selected aggregate values.
  A conditional call can assign back to the original variable, but a union of different states rejects the call, as other state-changing methods do.
  It is constrained to a state of `aggregate: false` whose `value` is not `"mapped"`, so it rejects a query made by an aggregate method, `exists`, or `map`, also at runtime.
- Types do not check the columns outside the keys, which PostgreSQL rejects with SQLSTATE `42803`, naming the column.
  Types cannot decide what is valid: a key can be an expression over a column that is itself no key, a primary key makes the other columns of its table valid, and fragments are opaque; a partial check needs a new part of the state on every query.
- A directly selected unfiltered `sum`, `min`, `max`, `avg`, `every`, `some`, or `stringAgg` has the nullability of its argument in a query of groups, since each returned group has a row ([decision](../decisions/aggregates/aggregate-nullability-in-groups.md)).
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
  - An aggregate method aggregates the groups: `.groupBy("a").count()` is the number of the groups, as `SELECT count(*) FROM (SELECT FROM t GROUP BY a HAVING ...) AS subquery`, and `.groupBy("a").max(p => sum(p.b))` is the largest sum of a group.
  - A query of groups that selects nested queries reads its page after an offset, and its first groups of `distinctOn`, from a derived source where [SQL generation](sql.md#nested-rows) tells, so that its nested queries run only for those groups.
- A [row lock](#row-locks) rejects a query of `groupBy`, and `groupBy` rejects a query with a row lock; [`update` and `delete`](mutations.md#rows-to-change) reject a query of `groupBy`, and `isTableQuery` is false for it.
- A sort key of a selected field is the position of its projection, such as `ORDER BY 2 DESC`; a sort key that is not selected is its expression, or a sort key projection of a derived source when the query is packed or reads its page from one ([SQL generation](sql.md#statements)).
- A nested query correlated on a key column is valid, such as a query of a relation by a grouped column of its parent, and one correlated on another column fails in PostgreSQL, as does one that holds a copy of a key of an expression, also with the same parameters, since PostgreSQL matches an expression with the keys only in the query of groups itself.
  A selected field of a query other than an aggregate or `exists`, such as of `get`, is the JSON of nested rows, which PostgreSQL has no equality of, so its reference throws, and such a query is a key as a scalar subquery of its value: returned from the callback, or selected through `expr`.
  A selected field of an aggregate or of `exists` without `map` or `transform` is a scalar, whose reference is a key as it is; with them, it is nested rows too.
- The compiler binds the parameter of a cast once in a statement ([SQL generation](sql.md#statements)), so the copies of a key built from one `param(type, value)` compile to equal text, which PostgreSQL takes for the key in `HAVING` and `ORDER BY`.
  Another parameter, such as of a value interpolated into `sql`, of an operator, or of `param` of an expression, is a parameter of its own at each place.
- Only the position of its projection refers to a key with such other parameters or with a query, since each other place has parameters and aliases of its own ([backlog](../backlog/queries-repeated-in-a-statement.md)).
  - A condition of `having` cannot read such a key, also through its field: `HAVING` cannot refer to a projection, so a field is a copy of its expression there.
    Lowering `having` through the projections of the fields, as the keys are, would change no SQL, since the compiler gives each occurrence of a source an alias of its own.
  - Moving the condition to `where` is valid only when it keeps the meaning of the whole predicate, and building the parameters of the key from `param` must change it at every place, also in grouping, not only in the condition; a key that holds a query has aliases of its own at each place anyway.
  - A condition on such a key beside an aggregate under `OR` cannot be written.
  - A sort key of such a key requires the query to select it, unless the query is packed or reads its page from a derived source, which selects the sort key: another executed query that a later selection replaces the field of has no projection of it.
- A key of a field that a later selection replaces, which holds a query, is lowered apart from its sort key, so their nodes differ and PostgreSQL rejects the query, with or without parameters.
- A helper that guarantees grouping carries it in its effect, narrows earlier aggregate selections, and rejects a query made by an aggregate, `exists`, or `map` in types.
  A query with a row lock rejects it at runtime, since types do not record the lock.
- The `fieldTypes` part of the state holds the type of the value of each selected field of a query of records, the values that it encodes and its operators, as `valueType` does for a query of values, which the references of `having` and the narrowing of `groupBy` read.
  `result` holds only the decoded values, which do not tell the operators ([decision](../decisions/aggregates/field-types-part.md)).
  - `select`, `clearSelect`, and the effect of a [helper](#helpers) keep it by the rules by which `select` merges the result: a numeric key as a string, a replaced field, an absent optional replacement, and each branch of a union.
    A field of a union of expressions is a union of references, each taking only its own values.
  - A fixed field and the rows of a nested query other than of one value have no type of a value, so their references have no operators; a query of one value, such as of `get`, has the type of its value, though reading its field throws.
  - `SelectedFieldTypes` defers the merge of each selection until the types are read: comparing states, such as with the constraint of a helper, relates its type arguments, while `having`, `groupBy` after a selection, or a structural comparison of them merges the types.
    Its parameter of the earlier types is declared covariant: TypeScript measures it as bivariant through the merge, which reduced a union of queries whose field is an expression in one and a fixed field in the other to the query of the expression.
- The second parameter of the callback of `having` makes a call cost more also when its callback reads no field, since TypeScript resolves the types of the parameters of both signatures to compare them ([decision](../decisions/aggregates/having-callback-parameters.md)).

## Exists

- `exists` makes a query of whether the query has a row, as a `boolean` value of rows `one`, whatever its rows and value, unless it is an aggregate query or a query of `exists`: it replaces the projections with the projection of `exists` and ends the guarantee of the row, since the query always returns one row.
  - It checks the rows that the filters, the limit, and the offset of the query choose, the groups of a query of [`groupBy`](#groups) with its keys and `having`, the distinct rows of a query of [`distinct`](#distinct-rows), or the first rows of a query of [`distinctOn`](#first-row-of-each-group), and ignores the selected fields other than those that `distinct` compares, nested queries among them, and the order, which the number of the rows of a page does not depend on.
  - Executed, it is `SELECT EXISTS (SELECT FROM ... WHERE ... LIMIT ... OFFSET ...)`, whose subquery selects the fields of `distinct` or the keys of `distinctOn`, since PostgreSQL requires a select list with them; selected as a field, `EXISTS (...)` in the select list rather than a packed row, unless [`map` or `transform` converts it](#converting-results); and in a condition, `EXISTS (...)`.
  - The methods that keep the rows apply to it as they apply before it, as to an aggregate query: `where`, `find`, and `findBy` restrict the rows that it checks, and `coalesce` keeps it as it is, since `EXISTS` is never `NULL`.
  - In types, it is marked as an aggregate query, `aggregate: true`, so that `get`, `pluck`, the aggregate methods, and `exists` reject it, as does the callback of a helper.
  - At runtime, the methods and lowering recognize a query of `exists` by the projection of `exists`, which only `exists` selects and `coalesce` keeps, as they recognize an aggregate query.

## Replacing NULL

- `coalesce` replaces a `NULL` value of a query of values, such as of `get`, `pluck`, or an aggregate, with a fallback, keeping the rows mode, so a missing row stays missing.
  It takes a value that the type of the value encodes, without a cast, so that PostgreSQL types the parameter by the value, such as `bigint` for the sum of `integer` values, or an expression; the type of the value decodes the result either way.
  - Types take the values that the `valueType` part of the state tells, as [queries in expressions](#queries-in-expressions) describe: those that the type of the value encodes, so that the sum of a `numeric` column takes a number; a query of records has `never`.
    It has one signature of both, since overloads would not make a call cheaper ([benchmark](../benchmarks/types/queries.bench.ts)).
  - Types take an expression of the values of the value, since its type decodes them, and keep `null` when the expression can be `NULL`.
    They check the values of the expression rather than its SQL type, as for the operands of operators, so PostgreSQL rejects an expression of a type that it cannot coalesce with the value, such as `text` with `numeric`.
  - Types remove only `null` from the value, which stands for `NULL` among the values of a type, as [types](types.md) state: `undefined` returned by a decoder stays.
    Of a type of [`transformWithNull`](types.md#values-of-null), they remove the value of `NULL` instead, and keep a `null` of its other values.
    `coalesce` preserves a JSON `null` value, which is not `NULL`, and the type of the value decodes it: to `null` for `json` and `jsonb`, which types keep in `unknown` of JSON values without a shape and which a shape of `of` leaves out, and to `jsonNull` for `jsonWithJsonNull` and `jsonbWithJsonNull`.
- An aggregate keeps its fallbacks apart from its call, which lowering builds, and lowering wraps the call in one `coalesce` with them in order; the projection of `get` and `pluck` wraps its expression.

## Nested queries and relations

- The references of the callbacks of a query, of `select`, `where`, `having`, `groupBy`, `orderBy`, `get`, `pluck`, the aggregate methods, and `update`, have the columns of the query source and the relations of its table in the schema context of the query, all as own enumerable properties, so returning or spreading them in `select` selects every field their type has.
  The relations make each call with a callback cost more in types ([decision](../decisions/queries/relations-in-callbacks.md)).
  A relation gives an unbound query of its related records over a new occurrence of the target table, in the context of the target table in the same schema, even for a query of a `Db`.
  Its relation filter compares the columns of the keys with SQL `=` in order, built from SQL nodes rather than by calling the `eq` operators of their types.
  In types, a schema context whose table key is `string`, such as that of the queries a `Db` accepts, has no relations, since queries of relations there would keep the queries of a `Db` from being assigned to them.
- The callback of `get`, `pluck`, and an aggregate method can return an expression or a query of one value, including the result of `defineExpression`.
  A scalar query supplies its expression through `expr`.
  Reading a value requires its type, while counting it requires only its SQL.
  - Without its row, such a query is `NULL`, as in an expression, and types give it its value there, `ScalarValue`, unlike a nested query of a selection, which keeps its rows mode: the projection of `get` and `pluck` is one scalar, which `coalesce`, a sort key, and the argument of an aggregate read as one.
  - The projection holds the node of the query, so that a sort key of the value is its projection and the statement evaluates the query once.
  - The argument of an aggregate does not refer to the source of its query outside the nested query, so the aggregate reads it from a derived source ([SQL generation](sql.md)).
  - Counts take a `ScalarQuery`; operations that use the type of the operand take a `TypedScalarQuery`, as the first operand of `coalesce` does.
    The state adds the relations of such a query, as those of a nested query of a selection; a query of a column and `count()` pay nothing for them, since the state of an aggregate of a callback is an alias of its own ([decision](../decisions/aggregates/aggregate-state-of-callbacks.md)).
- A selected field is an expression with a type, a query of either kind, also [converted in code](#converting-results), whose rows become the value of the field, or a fixed field.
  A nested query bound to a `Db` runs only in a statement of the same `Db`, since the statement takes the options of its `Db`, such as the PostgreSQL schema; lowering checks the `Db` by identity at any depth, and types do not check it.
  So `toSQL` of an unbound query rejects a nested query bound to a `Db`, which `$compile` of that `Db` compiles.
  Nested rows are the result that their query would give when executed; the state of the nested query adds the relations it selects to the state of the parent.

## Queries of `$select`

- `$select` of a `Db` and of a schema starts a bound or an unbound query of one record whose fields are the values of expressions, the results of independent queries, and fixed fields, with the first two selected in one statement without a source.
  It takes an object of the fields that the callback of `select` returns, under the same rules, and reads its keys and values when it is called.
  - The field of a query has the result that the query gives when it is executed: its rows are nested, so a query of one row without its row rejects with `NotFoundError` whose path is the field.
  - Its state has the record, rows `one`, and the relations that its queries select, as `SelectionState` gives them.
  - The methods `$select` are independent of the tables and relations of their schema, so that they are the same in every schema and `Db`; a query of `$select` of a `Db` is checked when it runs, as an awaited query is.
- The query is a `RecordQuery`, a class apart from `SelectQuery`, with the members that differ by kind and `toSQL`, since the methods of a query of a table have no source to apply to.
  It is covariant in its state and its kind, like `SelectQuery`.
  A selection rejects it as a field, in types and at runtime.
- `$execute` and `$compile` of a `Db` take a query of `$select`, a [query of `transform`](#converting-results), and a [mutation](mutations.md) beside a query of a table, and check them in the same way: in types the relations that they select, and at runtime their `Db`, the relations, the bound queries, and the tables at any depth.
  A [query of SQL text](sql-queries.md) executes when awaited instead.
  Their parameter is constrained by a union of the four classes rather than overloaded, since a call that matches no overload reports the errors of the last overload, which would name another class ([decision](../decisions/queries/execute-parameter.md)).

## Converting results

- `map` and `transform` convert the result of a query of a table or of a [mutation](mutations.md#results) in code after decoding, executed or nested, which changes the result in types but not the SQL.
  `map` calls its callback with each record or value, and `transform` once with what the query resolves to, also `null` or `undefined` of a missing row.
  Conversions run in their order, and the earlier ones feed the later ones; every `map` runs before every `transform`, since `map` does not apply after `transform`.
  - `map` does not call its callback for a missing row, which it tells from the absence of the row rather than from the value, since a row may decode to `null` or `undefined`.
  - `map` calls its callback with what a `NULL` value decodes to, `null` unless its type [decodes `NULL` to a value](types.md#values-of-null), such as of an aggregate without rows, since it is a value of its row rather than a missing row ([result modes](#result-modes)), and types tell the callback to handle it.
  - The callback of `map` takes one argument, and `transform` of the array gives the index ([backlog](../backlog/index-in-the-callback-of-map.md)).
  - A callback must return its result synchronously, since decoding is synchronous.
    Nothing would wait for a Promise in a field of nested rows, and `then` and `$execute` would need to type each result by what `await` makes of it, on every query.
    Types reject a result of which a member of the union has a method `then`, such as a Promise or a bound query, through `SynchronousResult`, which `any`, `unknown`, and a `then` that may be `undefined` pass.
    At runtime, a result with a callable `then` fails decoding, whichever the type tells, without calling its `then`, which would execute a bound query.
    Both checks are those of `kern-db` (`utils/synchronous.ts`), which the functions of `transformWithNull` of a type share ([types](types.md#values-of-null)).
    The rejection of a Promise that it fails on stays handled, since it would otherwise end the process after the query has reported the failure.
  - A callback that throws fails decoding, as a decoder of a type does ([SQL generation](sql.md#result-decoding)).
- They apply to a query of a table and to a [mutation](mutations.md#results); a query of `$select` and a [query of SQL text](sql-queries.md) lack them.
- `map` keeps a query of a table a `SelectQuery`, so that the methods that choose its rows apply after it, such as to define a query with a helper once and filter and count it where it runs: `where`, `find`, `findBy`, `orderBy`, `after`, `before`, `limit`, `offset`, `distinct`, `distinctOn`, `take`, `optional`, `nullable`, `required`, `all`, `use`, and those of a [row lock](#row-locks).
  - The aggregate methods and `exists` apply after it and drop the conversion, so their SQL and result are those without `map`, since no row is left for its callback, which is not called.
    A query of an aggregate or of `exists` that it converts still rejects them.
  - The methods that read or change the fields reject it, in types and at runtime, since the fields are what its callback receives: `select`, `clearSelect`, `groupBy`, `coalesce`, and `expr`; so do `get` and `pluck`, which return a value of a field of the rows and would silently drop the callback.
  - In types, `map` sets the `value` part of the state to `"mapped"`, which the states of those methods do not take, with no part of its own ([decision](../decisions/results/map-state.md)).
    The `valueType` part stays, which tells a query of records that it converts from a query of values for the [check of a helper](#helpers).
  - The result of `map` is no value of a column, so `null` of its missing row does not read as `NULL`: a filter of a query of a required relation that it converts makes rows `one` `nullable`, also of a query of values, and `nullable` applies to such a query.
  - After `map`, the [last overload of `orderBy`](#sorting-and-pagination) exposes only columns and relations to callbacks because the mapped result type does not identify the selected fields.
    At runtime, callbacks still receive the selected fields or value from before `map` as their second argument.
  - `insert`, `update`, and `delete` reject it at runtime only, as they reject a query with selected fields.
- `transform` returns a `TransformedQuery`, a class apart from `SelectQuery`, like `RecordQuery`, with the members that differ by kind, `toSQL`, the method `transform`, and [`comment`](#comments), which leaves the result as it is, so that no other method of a query applies after it, in types as well as at runtime, since each would change what its callback receives, as `take` changes the rows.
  - It has the type-only member `transformed`, which `SelectQuery` lacks, so that TypeScript rejects a query of a table as a query of `transform` by the missing member rather than by comparing their states ([decision](../decisions/results/transformed-member.md)).
  - It keeps the table and the relations of its query in its state, so that `$execute` and `$compile` check them.
- An expression takes no query that `map` or `transform` converts, in types as well as at runtime, since SQL reads the value of the query without its conversion: types require `value: true` of the states of `ScalarQuery` and `ValuesQuery`, the methods of `operandNode` and `valuesQueryNode` reject the query, and `sql` rejects it.
- A selection holds a converted query as a field of its rows, whatever its query is: a field of an aggregate or of `exists` becomes packed rows, since only their result plan holds a conversion ([SQL generation](sql.md#nested-rows)), and it is nested rows for the callback of `orderBy`.

## Queries of a Db

- A `Db` rejects a query bound to another `Db`.
- A `Db` compiles a statement with the tables of its schema, and the compiler rejects an occurrence of any other table at any depth of the statement, such as in a scalar subquery, `EXISTS`, a join, or a derived source, when it compiles the occurrence.
- A `Db` compiles a query with the relation definitions of its schema, and lowering rejects a query of any other definition at any depth, by identity rather than by name, so a relation that another schema declares with the same name and keys is rejected, while a tenant schema adds relations of its own and keeps the shared ones.
  In types, `$compile` and `$execute` reject a query whose state selects a relation that the relations of the `Db` lack by table key, name, kind, target, and `required`; types cannot tell two definitions of the same shape apart.
  A query that a callback of `get`, `pluck`, an aggregate method, or `update` returns adds its relations to the state, as a nested query of a selection does.
  A condition or another expression, such as of `expr`, does not carry the relations of its queries, so they stay out of the state, and only lowering rejects a relation of one that the `Db` lacks, at runtime.
  The relations of a query only accumulate in its state: `clearSelect`, `get`, `pluck`, the aggregate methods, and replacing a field keep them in types after the runtime drops their nested queries, which never under-approximates the relations that its selections need.
  An awaited query of a `Db` is checked only at runtime: the references of its `select` give the relations of the `Db`, but a nested query of another schema can select others.
- `$execute` of a query whose filters `none` marks compiles and checks the statement, such as for a row lock outside a transaction, and decodes the result of no rows without running the statement where the statement returns and changes no row: of a query of rows, of an update, and of a delete (`isNoneStatement` of `query/none.ts`).
  - The statement of an aggregate query and of a query of `exists` returns one row, so it runs, and so does a statement that holds a query of `none`, such as of `$select` or of a parent query.
  - Without groups, a statement aggregates its rows into one row when its select list or order holds an aggregate, also of a query nested in it whose arguments refer only to the statement.
    It runs when its fields, its sort keys, or the keys of `distinctOn` hold an `aggregate` node or a SQL fragment, or a nested query holds one that refers to a column of its table or holds a query.
    The check does not parse SQL fragments.
    For [fragments marked `scalar`](sql.md#nested-rows), such as the comparisons of [`after` and `before`](#rows-after-the-values-of-sort-keys), built-in calls such as `coalesce`, text operators, sequence functions and `caseWhen`, it checks only their operands.
    A query of groups has no group without rows, so it does not run.
  - An update or a delete runs when its fields hold such a node: PostgreSQL rejects an aggregate in `RETURNING`, and an update without values compiles to a select, which may aggregate its rows.

## Helpers

- `use` returns the query of its callback, which must have the source occurrence of the query the callback receives at runtime and its kind in types, so the query `use` is called on sets the binding.
  The check does not tell a derived query from an ancestor, which drops the clauses added after it.
  A callback can apply a clause in one branch and return the query it receives in the other ([decision](../decisions/queries/conditional-clauses.md)).
  Branches of a callback that leave different states give a union of queries, which takes the methods that keep the state, such as `orderBy`, and `where` unless one of the queries is guaranteed, but not those that change it, such as `select` and `take`, unless TypeScript reduces the union to a query of fewer fields ([decision](../decisions/queries/state-changing-methods-on-unions.md), [backlog](../backlog/conditional-filters-of-required-relations-in-use.md)).
- The callback of a helper of `defineHelper` receives a query of either kind whose result is a marker record.
  The effect of the helper is read from the query it returns and describes its selection, rows mode, and whether the callback ends the guarantee of the row, which its query starts with.
  - The effect records only the rows mode that the callback ends with: `required` is typed as `take`, so a query of one row keeps its rows mode in types while the helper makes it `one`, and a helper that calls `nullable` before `optional` or `required` passes types on a query of values and fails at runtime.
  - The effect records only whether the callback ends the guarantee, not which call ends it: a helper that calls `required` makes the row of a required relation `nullable` in types, as a filter does, while the helper makes it `one`.
    Branches that differ only by a filter give one query type.
    On a required relation, the branch without the filter keeps the guarantee and the other ends it, so the type allows both, and the methods that change the state, such as `exists`, apply.
    A branch that ends with rows `optional` or `nullable` does not affect the guarantee of the other branches.
  - The marker starts with no selected keys and accumulates their union on every selection, including through another helper.
    The marker prevents a branch selecting extra keys from being reduced to one selecting fewer fields or none, preserving possible overwrites of input fields.
  - The public type of a helper holds the record of the selected fields without the marker, so that the record of a query does not get it.
    Declarations can name the marker without an import, so that a module can export a helper whose `map` nests the record inside its result ([decision](../decisions/results/key-of-the-marker-of-a-helper.md)).
  - `ResultOf` of a helper gives the fields that its callback selects, what its `map` gives, or one value of `pluck` or `get` for each branch, without the fields or grouping of the query it is applied to ([decision](../decisions/queries/result-of-a-helper.md)).
  - Each branch must retain the marker on its records, convert records with `map`, or select a value with `pluck` or `get`.
    A record selection after `clearSelect` lacks the marker, an aggregate method or `exists` makes an aggregate query, and `transform` leaves no select query, so the helper rejects each.
  - A branch returning values requires a query of records, since its effect cannot tell which calls preceded the value ([decision](../decisions/queries/values-of-a-helper.md)).
    The callback's schema context carries a mark that survives the replacement of the record, so a separate query of values fails the check of the result.
    The effect replaces the entire selection with the value and carries its `valueType` for grouping, operators and `coalesce`.
    It applies the filter and the limit to one row of `get` as for records, then changes rows `nullable` to `optional` as a direct `pluck` does.
    A helper that only filters or sorts keeps the selected value and its type.
  - The callback of `map` in a helper keeps the fields selected before the helper where its result keeps the marker, which TypeScript copies through a spread, the rest of a destructured record, and a generic function of the record ([decision](../decisions/results/fields-kept-by-map-of-a-helper.md)).
    The effect records such a result as an extension of the record: its fields, which the record merges as those of `select`, and the keys that the helper knows and the result lacks, whose fields types take for removed by the callback.
    The helper knows the keys that the marker lists, of the fields that it has selected, and those of the fields that a result of an earlier `map` gave; the marker of a selection under a key of any string lists every key.
    In the callback of a helper, `map` also adds the keys of the fields of such a result to the `fieldTypes` part of the state, so that the effect tells a field that a later `map` removes; outside of a helper, `map` leaves the part as it is.
    A field of the query becomes optional, keeping its type, where the result gives a field under a key that the helper knows as optional, since types do not tell whether the callback removes it.
    Where only some results of an earlier `map` gave the key that the result lacks, types leave the field of the query out, while the record keeps it where that `map` did not give the key.
    A marker other than that of the row that the callback receives does not tell the fields of the query: it comes from a record inside the row, such as one that an earlier `map` wrapped in an object or an array, also with fields added inside, or from a record of another query, such as of a nested query.
    With such a marker, the helper knows every key, as after a selection under a key of any string, so types take every field of the query that the result lacks for removed.
    Types tell markers apart by their keys, so a record of another query with the same keys passes for the record of the helper ([decision](../decisions/results/fields-kept-by-map-of-a-helper.md)).
    Any other result, such as a new object or a string, replaces the record, for each member of a union.
    A record that the callback puts inside its result, such as in an object or an array, lacks in types the fields that only the query selects before the helper ([backlog](../backlog/records-nested-in-the-results-of-map-of-a-helper.md)).
    Where the helper is applied to a query whose records lack the marker, types remove the marker from these records as well, within a few levels of object literals, arrays, and tuples, and leave any other type that holds one as it is, such as a class or a `Map`; applied in a callback to the query of another helper, whose records have the marker, they keep it, since a later `map` may take one out ([decision](../decisions/results/records-nested-by-map-of-a-helper.md)).
    There, an optional field of such a record and its fields under a key of any string get the type of the field of the query as well, which the record keeps where the callback does not give it.
    Types give the callback only the fields that the helper selects and those of an earlier `map`, while at runtime it also receives those selected before the helper.
    The callback must leave the fields that the helper does not know as they are, or replace the record: types take them for unchanged where the marker stays, also when a generic function removes one by its key, such as `omit(row, "id")`, or converts fields by their types, such as each `Date` to a string, which TypeScript does not tell; a function that converts every field changes the marker too, so its result replaces the record.
    A parameter of the callback with a type of its own, such as of a function that is not generic over the record, has no marker, so its result replaces the record.
    A query of values, and one that `map` already converts, reject a helper that selects fields or maps them, as the callback could not read their fields.
    A query of values also rejects a helper with any branch ending in rows `nullable`.
    A helper that only filters applies to a query that `map` converts.
    The check of a mapped result rejects a helper that maps a value by the `valueType` part that `map` keeps.
  - A helper that only selects fields and maps them also applies to a [mutation](mutations.md#helpers), with its `use`.
  - A branch selecting records adds or replaces fields and the [types of their values](#groups) by the same merge as `select`.
  - The aggregate fields and values of a helper narrow on a grouped query, whether the helper or the query groups it.
    A helper that groups only conditionally does not narrow them.
  - A helper checks that its callback returns the input query or one derived from it, also when called directly.
    The returned query keeps the kind and the `Db` of the input query.
- The callback of a helper defined with a query of a schema or a `Db` receives a query of its schema context in types, and at runtime the query it is applied to, whose schema shares the definitions of the relations by identity when it includes that schema.
  The callback reads relations by name from the query it is applied to, so applying a helper that selects relations of its schema context requires a query of its table under the same key with those relations, also when it is called directly.
  Relations of other schemas that the helper selects, such as of an independent query that it nests in a field, stay in the state of the result for the `Db` to check; a helper defined with a table reads no relations.
  The effect does not record the relations that a condition or a key of `groupBy` of the callback reads, which stay out of the state, so types accept a helper that filters or groups by a relation of its schema context on a query without the relation, where the callback fails to read it.
- `defineExpression` returns its callback, so it only gives the callback its types: a query of a schema or a `Db` gives the relations of its schema context, and a table only the columns.
  At runtime, the callback receives the references that its caller passes, so it refers to the columns of their occurrence of the table, in whichever query it is called.
  - A call has the type that the callback returns, which must be an expression or a query of one value, so it keeps the nullability and the operators of its values, and `select` takes it as it takes that value: an expression without a type, such as a raw fragment of `sql`, cannot be selected ([selection](#selection)).
  - The result is a type parameter, which gives `and`, `or`, and `not` in the callback no table, so they reject objects of column values there; `matches` and a `where` in the callback take them.
    No signature was found that both keeps the type of an expression and takes such objects in `or`, which reads its table from the contextual return type: a type parameter of the result gives none, and an overload is not retried for a nested call.
  - The further arguments are a tuple of the parameters of the callback, as of `defineHelper`, so a parameter without a type is `unknown`, and using it fails in the callback.
  - An expression defined with a query of a schema or a `Db` requires the relations of its schema context, so a query without them, such as of `from(table)`, calls only one defined with a table.
- A helper checks the query it is applied to by the constraint of its state rather than by a conditional type: TypeScript defers a conditional type of a generic state and accepts a query for it only when the query fits both branches, one of which is the error.
  A state constrained to `value: false` accepts helpers that select fields or values, map records, or end with `nullable`.
  A helper that reads relations requires a schema context with those relations.
  The constraint of `value` is `false` or the error that names what the helper cannot do, so that the error of a query of values names it; for a missing relation, TypeScript names the relation itself.

## Open questions

- An optional field of a dynamically selected column whose key names a member of `Object.prototype`, such as `toString`, reads the inherited member when the query does not select it, whereas its type is the value of the column or `undefined`.
  Records without a prototype would change every record that queries return, such as for `toStrictEqual`, string conversion, and the speed of objects in V8, and adding the type of the inherited member to such fields needs another check of every key; neither is done.
