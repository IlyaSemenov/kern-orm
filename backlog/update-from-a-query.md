# Update from a query

An update from the rows of a query, `UPDATE ... FROM (SELECT ...)` matched by a key, with the query as a [source](../contributing/architecture/queries/sources.md).

- With [window functions](other-options-of-aggregate-functions.md) such as `row_number() OVER (ORDER BY ...)`, it would let [`reorder`](../contributing/architecture/reorder.md#statements) of `@kern-orm/reorder` set the values of the shifted records and of the moved record in one statement after its lock, in place of its read and its two updates.
- [Updating records with values of each](updating-records-with-values-of-each.md) needs the same statement with the rows of `VALUES`.
