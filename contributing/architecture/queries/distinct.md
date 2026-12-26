# Distinct rows

- `distinct` makes a query remove the duplicates of its rows, as `SELECT DISTINCT`.
  It applies only to a query of many rows, in types and at runtime, since a query of one row must find a second row to reject it, which `distinct` could hide.
  - It compares the fields that the query selects when it compiles, as PostgreSQL compares a select list, so `select` and `pluck` apply before and after it, `get` after it, and `get` and `pluck` replace what it compares; a fixed field has no projection, so it is not compared.
  - It keeps the state in types, as `limit` does, so that a conditional call assigns the query back to its variable and gives no union of states, which `select` and the other methods that change the state would reject.
  - A helper that calls it passes types when it is applied to a query of one row and fails at runtime, as a helper that paginates does, since its effect does not record it.
- A query of `distinct` that SQL cannot give the rows of rejects at lowering, wherever it is, with an error that names the reason:
  - A query without fields that SQL selects, such as without a selection or of only fixed fields: PostgreSQL has no `SELECT DISTINCT` without a select list, and such a query has nothing to compare.
  - A field of nested rows, also of an aggregate or of `exists` that [`map` or `transform` converts](results.md#converting-results): nested rows are JSON, which PostgreSQL cannot compare.
    A field of an aggregate or of `exists` without a conversion is a scalar, compared by its value.
  - A sort key other than a selected field, as [SQL generation](../sql.md#statements) tells them by the same column or the same expression node: duplicates can differ in its value, so PostgreSQL rejects it, and in packed rows, whose sort keys become projections of their derived source, it would be compared too and leave duplicates.
- The [aggregate methods](aggregates.md) and [`exists`](aggregates.md#exists) read the distinct rows of the fields that the query selects when they are called, such as the number of the distinct pairs of two columns for the total of a page, which `countDistinct` of one column does not give.
  They replace the fields, so the node of the query keeps them in `replacedFields`, from which lowering builds a derived source of the rows, as [SQL generation](../sql.md) tells.
  - The argument of an aggregate must be a selected field, by the same column or the same expression node, as a sort key must be, since duplicates can differ in any other value; lowering rejects another argument wherever the query is.
    The callback of an aggregate method does not receive the selected fields, so it gives a selected expression only by the node of the expression held apart.
  - Lowering checks the query of those fields as it checks the query that selects them, also its order, which `count()` and `exists` do not depend on.

## First row of each group

- `distinctOn` makes a query keep the first row of each group of its rows with equal values of its keys, in the order of the query, as `SELECT DISTINCT ON`, such as the latest submission of each user.
  - Its keys are column keys, or a callback that returns a key or an array of them, each an expression or a query of one value, with the second parameter as in [`groupBy`](aggregates.md#groups); each call adds keys after those of earlier calls, and a call without keys rejects at runtime, since an empty list built in code would keep every row.
  - `NULL` values of a key are one group, as PostgreSQL compares them.
  - It applies only to a query of many rows, in types and at runtime, and keeps the state in types, as `distinct` does.
  - It is a method apart from `distinct`, since `distinct` of an empty list of keys built in code would compare every field.
- The order of the query chooses the first row of each group and is the order of the rows, so an order that sorts by a value other than the keys must sort by all the keys before it, in any order and directions, as PostgreSQL requires; lowering rejects another order, wherever the query is, with an error that names the rule.
  Without an order, each group gives any of its rows, and an order of only keys may omit some, which PostgreSQL adds.
  - A sort key is a key when it is the same column, or the same expression node that a projection of the query has, as [SQL generation](../sql.md#statements) tells them, so that both compile to the same column or position.
    Another expression may compile at each place with parameters and aliases of its own, so PostgreSQL may find the two unequal; lowering checks the order before packing, which would add the expression to the projections of its derived source and make both positions, so that the contract is the same wherever the query is: a key of an expression that the query sorts by requires the query to select it, and a field that `clearSelect` or a later selection removes is no longer selected.
  - Lowering does not add the keys to the start of the order, which would hide that the rows are sorted by the keys first; rows in another order, such as the latest submission of each user, newest first, need a derived source of the first rows ([backlog](../../../backlog/first-rows-in-another-order.md)).
- The fields are not compared, so the query selects nested rows and fixed fields; a query without a field that SQL selects rejects at lowering, since PostgreSQL requires a select list with `DISTINCT ON`.
- A query of `distinctOn` that selects nested queries reads its first rows from a derived source where [SQL generation](../sql/nested-rows.md) tells, so that its nested queries run only for the first rows.
- With [`groupBy`](aggregates.md#groups), it keeps the first group of each key, such as the most common value of each key.
- The [aggregate methods](aggregates.md) and [`exists`](aggregates.md#exists) read the first rows, such as the number of the groups, or the sum of a column of the first rows in the order of the query, from a derived source of them, as [SQL generation](../sql.md) tells.
  - They replace the fields, as of another query, and read the fields that the keys, the order, and the argument of an aggregate read through their projections, so that the node of the query keeps them in `replacedFields`; the source selects no other field.
    The source selects the keys, so an aggregate or `exists` needs no field that SQL selects, which the rows of the query need.
  - Lowering checks the order as it checks the order of the query that selects those fields; `count()` and `exists` do not depend on it.
  - The source evaluates the argument for every row that `DISTINCT ON` reads, also a query in it ([backlog](../../../backlog/queries-in-aggregates-of-first-rows.md)).
- `distinct` and `distinctOn` reject each other, and so do a [row lock](locks.md) and `distinctOn`, since PostgreSQL rejects a lock with `DISTINCT ON`, and [`after` or `before`](sorting.md#rows-after-the-values-of-sort-keys) and `distinctOn`.
  Types accept these calls, since they keep no part of the state for `distinctOn`.
- [`update` and `delete`](../mutations.md#rows-to-change) reject a query of `distinctOn`, and `isTableQuery` is false for it.
- A helper that calls it passes types when it is applied to a query of one row and fails at runtime, as one of `distinct` does.
