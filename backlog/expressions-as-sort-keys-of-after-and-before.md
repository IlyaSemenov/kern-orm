# Expressions as sort keys of `after` and `before`

[`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) of a query that sorts by an expression other than the rank of `NULL` of a column, such as a selected field of an expression, an aggregate, or related records, which they reject, with a positional form of the values, since an expression has no column key ([decision](../contributing/decisions/queries/rows-after-the-values-of-sort-keys.md)).

- A query over the [rows of the query](../contributing/architecture/queries/sources.md) sorts by such an expression as a column, with its key, but PostgreSQL may compute it for many more rows than those of a page, so decide which cases still need it.
- Encoding a value needs the type of each sort expression, which the order of the node does not keep.
- A sort key of an aggregate of the groups of the query compares in `HAVING`, not in `WHERE`.
- A sort key of a subquery, such as of related records, is evaluated at every comparison, up to three times for each row, unless the condition reads it once, such as from a derived source.
- Whether an expression is `NULL` is unknown, so the condition compares it as a nullable column.
- An array is rejected, so `after([...])` stays free for the positional form.
