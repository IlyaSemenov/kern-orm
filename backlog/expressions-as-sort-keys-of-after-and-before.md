# Expressions as sort keys of `after` and `before`

[`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) compare a selected field of an expression, but not of an aggregate or a query, and know less of an expression than of a column.

- A sort key of an aggregate of the groups of the query compares in `HAVING`, not in `WHERE`.
- A sort key of a query, such as of related records, would be in the condition several times, and PostgreSQL may evaluate each apart.
- A query over the [rows of the query](../contributing/architecture/queries/sources.md) sorts by both as columns, but PostgreSQL may compute them for many more rows than those of a page, so decide which cases still need a direct form.
- Whether an expression is `NULL` is unknown, so the condition compares it as a nullable column, whose alternatives of `NULL` an index does not bound, also for one that is never `NULL`, such as `lower()` of a column that is not nullable.
- `withSortKeyText`, `toSortKeyValues`, and `paginateByCursor` reject an expression, also of a [computed column](../contributing/architecture/queries/selection.md#computed-columns), since its type tells how to decode it, not its PostgreSQL type, to which they cast the text.
  So a list sorted by a property of a `jsonb` column, such as a city, has no cursors, although `after` takes the selected value.
  The application would state the PostgreSQL type of the expression, such as by the type of the selected field or in the declaration of the computed column.
  Alternatively, the query would read the type by `pg_typeof` and the cursor would keep it, but anyone can change a cursor, so its type must be checked before it becomes a part of the SQL text.
- A list that sorts by a correlated query chooses the IDs of a page first and loads their fields and relations after it.
  Test that the order of the page survives, with `NULL`, equal values, and `before`.
