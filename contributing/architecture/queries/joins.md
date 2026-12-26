# Joins

- `join` and `leftJoin` add a source to `joins` of the node of a query, as `JOIN` and `LEFT JOIN` with a condition ([decision](../../decisions/queries/joins.md)).
  A query of a relation through a table has a joined source of its own, which comes first ([nested queries and relations](selection.md#nested-queries-and-relations)).
- They are clauses of the `SELECT` of the query, as `where` is, so a join applies before the limit, the offset, and `distinctOn`, also when it is called after them.
  They apply only to a query of many rows, in types and at runtime, since a join can repeat the one row of a query of `take` or `find`.

## Sources

- The first argument is an object of one source under its name.
  Types reject no source, several sources, and a key that is optional or not a string literal, by `NotOneSource`, and the runtime rejects an object without exactly one own enumerable string key, as `Object.keys` gives them.
  Types check every branch of a union of objects, and take an object of an interface.
  - The runtime rejects a name that the query already joins a source by, which types do not check, since they do not tell every source: a [helper](helpers.md) can join one in only some of its branches, and its callback does not see those of the query it is applied to.
  - A name is any string, such as `toString`, so the sources are kept in objects without a prototype.
- The source is a query without clauses, as `hasNoClauses` tells, such as a table of a `Db` or a schema or a query of `from`, of a table or of the [rows of a query](sources.md), also with `includeDeleted`, or a result of [`cte`](sources.md#common-table-expressions).
  Types reject a query of values, an aggregate query, a query of `exists`, and a query of `map`, and only the runtime rejects the other clauses, such as `where`, `select`, and `limit`.
- A callback in place of the object receives the references of the query before the join, and returns the object of a query of `from(query)`, which can read them, or of a result of `cte`, which cannot ([decision](../../decisions/queries/joins.md#a-callback-for-lateral)).
  - The node of such a join is `lateral`: its source sees the sources before it.
    The compiler writes `LATERAL` for every such subquery, also one that does not refer to the current row, and reads the rows of [`cte`](sources.md#common-table-expressions) by their name, without it.
  - The condition defaults to `TRUE` when omitted.
    An object without a condition is rejected, in types by `ObjectNeedsCondition`, a member of the signature of a callback, so that completion shows no signature that only rejects.
  - A table is rejected, in types by `NotLateralSource`, since it has nothing to read the references with.
  - The signature of a callback comes before that of an object, so that TypeScript gives the callback the types of its parameters, and the error of an object names the reason of its own signature.
- Each call creates a new occurrence of the table, so that a query can join one table several times.
- The node of a join keeps the `Db` that the query of its source is bound to, and `lowerJoins` checks it wherever a statement reads the sources of a query, as lowering checks the `Db` of a nested query.

## Conditions

- The condition is a Boolean expression, a query of one Boolean value, or a callback that returns either, whose references have the columns of the sources joined so far, also of the source that it joins.
  - Types reject an object of known column keys, also in `and`, `or`, and `not`, and the runtime rejects any object that the expression still holds, such as an empty one, with an error that names `matches`: `or` of an object and `TRUE` is `TRUE` before the join sees it.
  - In the condition of `leftJoin`, the columns of the source keep their nullability in types, since PostgreSQL evaluates the condition only for its rows.
- The [default scope](filters.md#default-scope-of-a-table) of the table of the source is a part of the condition rather than of `WHERE`, so that `leftJoin` keeps a row whose only match it filters out.
- The condition holds queries, which `lowerJoins` lowers.

## References

- The callbacks after a join receive the columns of the sources by their names under `$joined`, a getter of the prototype of the references, as [`$through`](selection.md#nested-queries-and-relations) is, so that returned or spread references select no field of it.
  - The [context of the query](selection.md#nested-queries-and-relations) holds the sources at runtime, and the `refs` of the schema context their references in types, as `JoinedRefs` of each join, whose intersection gives the sources of every join.
  - `$joined.form` has no relations.
    Column keys name only the columns of the table of the query, and object conditions of `where` and `having` its columns and relations, also a relation of the name of a source.
- After `leftJoin`, each column has the types of an aggregate of it without rows (`NullableExpression`): the values of its type or `null`, or the value that the type reads `NULL` as.
  At runtime, the source is `nullable`, so that the conditions of [`after` and `before`](sorting.md#rows-after-the-values-of-sort-keys) of another query do not take its columns for values that are never `NULL`.
- The state keeps the tables of the sources rather than their queries, so that the emitted declaration of a query with joins does not repeat the types of whole queries.

## Joined rows in other clauses

- The aggregate methods, `exists`, `groupBy`, `distinct`, and `distinctOn` read the joined rows, in which a record of the query can come several times.
- `find` and `findBy` take [one row by a limit](filters.md#finding-by-a-key).
- A [row lock](locks.md) locks only the rows of the table of the query.
- `after`, `before`, and `withSortKeyText` take a sort key of a joined column from the [selected field](sorting.md#rows-after-the-values-of-sort-keys) of the column.
- A [mutation](../mutations.md#rows-to-change) rejects a query with joins.
- A page after an offset stays on its table when a [nested query reads a joined source](../sql/nested-rows.md).
