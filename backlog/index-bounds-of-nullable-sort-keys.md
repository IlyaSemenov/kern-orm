# Index bounds of nullable sort keys

[`after`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) after `NULL` of a rank of `NULL` compares the rank without the column in two cases, which an index of the rank, the column, and the sort keys after it bounds only up to the rank, so PostgreSQL passes over the rows of `NULL` before the values.
`before` does the same in these cases with the opposite directions and places of `NULL`.

- `NULL` of a rank that comes first, such as of `row.score.isNotNull()` in ascending order, `(score IS NOT NULL, id) > (FALSE, $1)`: about 16 times as long as the rows of the rank that comes last in the [benchmark](../benchmarks/suites/keyset-filter.ts), for 5000 rows of `NULL` up to and including the values.
  The rows after the values are the rest of the rows of `NULL` and all the rows of the other rank.
- `NULL` of a rank that comes last after sort keys of its direction, such as `(rank, score IS NULL, id) > ($1, TRUE, $2)`: the scan passes over the rows of `NULL` of the same values of the sort keys before the rank.
  The rows after the values are the rest of those rows of `NULL` and the rows of the next values of the sort keys before the rank.

No condition was found that the index bounds by every column, since each case is two ranges of the index, while a comparison of rows that compares the column reads `NULL` as unknown ([decision](../contributing/decisions/queries/rows-after-the-values-of-sort-keys.md#sql-forms)).
A candidate is two branches of `UNION ALL`, one of each range, each bounded by the index and read in the order of the query, with the limit and the offset of the query over both.
