# First rows after the values of sort keys

[`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) of a query of [`distinctOn`](../contributing/architecture/queries/distinct.md#first-row-of-each-group), which they reject, since a filter of the rows that `DISTINCT ON` reads would change the first row of each group rather than keep the first rows after the values.

- [`from(query)`](../contributing/architecture/queries/sources.md) of the first rows takes `after` and `before`, so decide whether the direct form is still worth it.
- A derived source of the first rows, filtered outside it, keeps them, as one does for [first rows in another order](first-rows-in-another-order.md).
