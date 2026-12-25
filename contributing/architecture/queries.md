# Queries

- **Query** (`query/`): immutable query object wrapping a semantic query node (`query/node.ts`), whose fields are expressions, the rows of nested queries, or fixed fields.
  Its type carries one state object of its table, the schema context of its relations, the record or value of its rows and the type of its value, its result mode, and the relations whose records it and its nested queries select; a method replaces only its own parts, so new state is a new part rather than a new type parameter.
  The schema context is the relations of the schema the query starts from, by table key, and the key of its table there, so the same table queried from schemas of different relations gives different types.
  A query of `from(table)`, over the [rows of a query](queries/sources.md), and of a table without relations in its schema, has the context without relations, and a query whose table has relations is also a query of the same table without them in types.
  At runtime, a query holds the context of its table in the schema or `Db` it starts from, which each of them creates once for each of its tables, whose relations the references of `select` start; a query of `from(table)` holds the context without relations.
  A query is covariant in its state and its binding, as `out` declares on `SelectQuery` and TypeScript checks: its methods take the query they are called on from `this`, and of them only `toSQL` reads the binding of the class, so that comparing two queries of different states, such as the entries of two `Db` types or a query passed to `$execute`, compares their states rather than their methods ([decision](../decisions/queries/query-methods-typed-by-this.md)).
  - The methods that keep the state in types, `orderBy`, `limit`, `offset`, `distinct`, `distinctOn`, `where`, `having`, `after`, and `before` of a query whose row is not guaranteed, and `use`, which returns the query of its callback, take the whole query, so that they also apply to a union of queries; `where`, `having`, `after`, and `before` of a guaranteed query change its state.
  - A method that changes the state takes the state and the binding of the query, which TypeScript cannot infer from a union of queries of different states, so such a union rejects it ([decision](../decisions/queries/state-changing-methods-on-unions.md)).
  - A parameter that takes queries of other states, such as of `$execute`, `$compile`, and `defineHelper`, and a nested query of a selection are typed by `SelectQuery` with either binding, those of `$execute` and `$compile` also by the `RecordQuery` of `$select`, and those of `$execute` and `$compile` and a nested query also by a [query of `transform`](queries/results.md#converting-results); a copy of a query made by spread or rest lacks its methods, so it is not a query.
- The classes of queries, `SelectQuery`, `TransformedQuery`, `RecordQuery`, and `MutationQuery`, share no base class, so each declares `[queryState]`, `db`, `then`, `catch`, `recover`, `finally`, `toSQL`, and [`comment`](queries/execution.md#comments); only these declarations repeat, since `executeOnAwait`, `getQueryCatch`, `getQueryRecover`, `getQueryFinally`, and `compileToSQL` of `query/binding.ts` and `createComment` of `sql/comment.ts` of `kern-db` hold the logic ([decision](../decisions/queries/query-classes-without-base-class.md)).
  The symbol `queryState` keys the state in types only.
  Read it through `StateOf<Q>` so that a consumer can emit the declaration of a method such as `db.$execute` ([internal types](compatibility.md#public-and-internal-types)).

`QueryBinding` tells whether a query is bound to a `Db`.

- An unbound query starts from a schema, needs no database connection, and can be defined at module level.
  A `Db` can execute it with `$execute` if its schema contains the tables and the selected relations of the query and every bound nested query belongs to that `Db`.
- A bound query starts from a `Db` and executes there when awaited or nested in a query that the same `Db` runs; its methods return queries bound to the same `Db`.

## Query objects

- Common operations such as adding sort keys are query methods.
  `query/derived/` holds standalone functions that derive a query from another, such as [`reverseOrderBy`](queries/sorting.md), and compose through [`use`](queries/helpers.md) ([decision](../decisions/queries/methods-and-functions.md)).
  They can call `derive` in `query/select.ts` just as the methods of `SelectQuery` do, without a dependency of the class on these functions.
  They check for a `SelectQuery` of the same copy of the ORM with `checkSelectQuery`, since a helper can also receive a mutation.
- Reusable query nodes hold no connection, transaction, or per-execution state.
- Nodes, queries, and their nested objects, such as query filters and column attributes, are frozen.
  Arrays of nodes, such as operands and projections, are immutable only by their `readonly` types, since freezing an array makes iterating it many times slower on every query built and compiled ([decision](../decisions/queries/unfrozen-node-arrays.md)).
  Parameter nodes hold their values by reference and encode them on every compilation.
  `where` reads the keys and values of an object of column values when it is called; a condition built in advance holds its objects by reference until then.
  A `Db` copies its bind options when it is bound.
- Only a bound query has a callable `then`, at runtime as well as in types, so returning an unbound query from an async function never executes it.
  When the binding is unknown, the query may execute, so awaiting it or returning it from an async function is a type error.
  Its `then` may be `undefined`, so `Promise.resolve`, `Promise.all`, and a `then` callback that returns it type their result as the query itself even when it executes; `$execute` executes it.
- `catch` and `finally` of a bound query execute it as its `then` does, once for each call, and settle as those of a Promise of its result.
  They are typed by the binding, as `then` is: those of an unbound query are `undefined`, at runtime as well as in types, and TypeScript rejects a call of those of a query with either binding ([decision](../decisions/queries/catch-and-finally-typed-by-binding.md)).
  They are accessors of the classes, while the constructor assigns `then`, so that deriving a query does not assign them.
  TypeScript allows calls of them on a union of bound queries of different states or classes, as on a union of Promises.
  A bound query has no `Symbol.toStringTag`, so it fits `PromiseLike` and not `Promise`, which has started and settles once ([decision](../decisions/queries/queries-not-promises.md)).
- One class serves both bindings: the members that differ by binding, `then`, `catch`, `recover`, `finally`, `db`, and the options of `toSQL`, are typed by the binding parameter rather than declared by a subclass, so a query with either binding is one type whose overloaded methods TypeScript can call, and a function generic over the binding keeps it.
  `then`, `catch`, `recover`, and `finally` of a bound query are the interfaces `BoundQueryThen`, `BoundQueryCatch`, `BoundQueryRecover`, and `BoundQueryFinally`, which `kern-orm/internal` exports for the declarations of consumers that name them ([decision](../decisions/queries/bound-members-as-interfaces.md)).
  Methods take the binding from the query they are called on, so they apply to a union of a bound and an unbound query of one state, such as of a conditional expression, and a method that changes the state gives a query with either binding.

## Query features

- [Selection](queries/selection.md): the fields of `select` and `clearSelect`, fixed fields, the references of callbacks and the queries of relations, nested queries, and the queries of `$select`.
- [Queries as sources](queries/sources.md): the columns, the rows, and the lowering of the queries that `from` and `unionAll` take, and what a query over their rows can do.
- [Joins](queries/joins.md): the sources, the conditions, and the references of `join` and `leftJoin`, and what the other clauses do with the joined rows.
- [Results](queries/results.md): the rows modes of `take`, `optional`, `nullable`, `required`, `get`, and `pluck`, the guarantee of the row of a required relation, and the conversions of `map` and `transform`.
- [Filters](queries/filters.md): the conditions of `where`, `whereDefined`, `matches`, and `none`, queries as operands of expressions, of `in`, and of `expr`, the keys of `find` and `findBy`, and the queries of a singleton table.
- [Sorting and pagination](queries/sorting.md): the sort keys of `orderBy` and `reverseOrderBy`, `limit`, `offset`, and `requireOrderedRows`, the conditions of `after` and `before`, and the text of sort columns of `withSortKeyValues`.
- [Distinct rows](queries/distinct.md): `distinct` and `distinctOn`, the fields and the order that lowering checks for them, and the aggregates and `exists` of their rows.
- [Aggregates](queries/aggregates.md): the aggregate methods and the aggregate functions of selections, the groups of `groupBy` and `having`, `exists`, and `coalesce`.
- [Row locks](queries/locks.md): `forUpdate` and the other row locks, the queries they apply to, and the order in which a statement locks the rows of its nested queries.
- [Helpers](queries/helpers.md): `use`, the effects and the checks of helpers of `defineHelper`, and `defineExpression`.
- [Execution](queries/execution.md): `recover`, the statement comments of `comment`, and how a `Db` checks the queries it compiles and resolves a query of `none`.
