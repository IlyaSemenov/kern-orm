# Scalar fragments of kern-orm in pages after an offset

A page after an offset keeps the nested queries on its table when a nested query holds a SQL fragment that refers to a column of the table, also through a query nested in the fragment, as [contributing/architecture/sql.md](../contributing/architecture/sql/nested-rows.md) states, since a fragment may aggregate the rows of the query.
A fragment marked `scalar`, such as of the comparisons of `after` and `before`, does not count, but other fragments that kern-orm builds are known to be scalar too, such as the `coalesce` of the fallbacks of an aggregate in `form.fields.max("id").coalesce(form.id)` and the [functions of expressions](../contributing/architecture/types/expressions.md#functions-of-expressions), yet they keep the page on its table.

- Mark such fragments `scalar` too.
- Research first which fragments refer to the columns of a parent row: the fallbacks of aggregates, and possibly generic operators and the operators of custom types.
- Aggregates of a nested query whose arguments read both its source and a column of the table also keep the page on its table; telling them apart needs the sources of the query that holds them.
