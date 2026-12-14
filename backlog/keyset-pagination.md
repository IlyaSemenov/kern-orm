# Keyset pagination

A package of pages and cursors on top of [`after` and `before`](../architecture/queries.md#rows-after-the-values-of-sort-keys), such as a page with the cursors of its first and last rows, as other projects give ([comparison](../comparison/queries.md#rows-after-the-values-of-sort-keys)).

- The cursor of the next page is the values of the sort keys of the last row, which the query must read also when it does not select them; how code outside kern-orm reads the sort keys of a query, which its node keeps as expressions with directions, is not designed.
- The previous page is the rows after the first row in the opposite order, reversed, which needs the order of the query reversed, also the places of `NULL`.
